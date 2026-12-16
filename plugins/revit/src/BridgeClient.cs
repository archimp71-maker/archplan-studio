using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;

namespace ArchPlan.Bridge
{
    /// <summary>
    /// Loopback HTTP client for the ArchPlan Studio bridge (BRIDGE_PROTOCOL.md §1/§2).
    /// Uses HttpWebRequest (synchronous, no extra references on net48), proxy disabled, UTF-8 everywhere.
    /// Thread-safe: may be used from the Revit UI thread and from the Live Link timer thread.
    /// </summary>
    public static class BridgeClient
    {
        public const int DefaultPort = 47800;
        public const int LastPort = 47809;
        public const int HealthTimeoutMs = 500;
        public const int SceneTimeoutMs = 5000;
        public const int EventTimeoutMs = 2000;
        public const string PluginVersion = "1.0.0";

        private static readonly object Sync = new object();
        private static int _port; // 0 = unknown

        /// <summary>Product string for the hello event, e.g. "Revit 2024". Set by App on startup.</summary>
        public static string Product = "Revit";

        public static int CurrentPort { get { lock (Sync) return _port; } }

        public static string BridgeDir =>
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ArchPlan", "bridge");

        public static string PortFile => Path.Combine(BridgeDir, "port.txt");

        public static string SceneFile => Path.Combine(BridgeDir, "scene.json");

        public static void ResetPort() { lock (Sync) _port = 0; }

        /// <summary>
        /// Finds the running ArchPlan app: port.txt first, then 47800…47809 via GET /health.
        /// Returns the parsed /health object or null when not reachable.
        /// </summary>
        public static Dictionary<string, object> Discover()
        {
            var candidates = new List<int>();
            int known = CurrentPort;
            if (known > 0) candidates.Add(known);
            int filePort = ReadPortFile();
            if (filePort > 0 && !candidates.Contains(filePort)) candidates.Add(filePort);
            for (int p = DefaultPort; p <= LastPort; p++)
                if (!candidates.Contains(p)) candidates.Add(p);

            foreach (int port in candidates)
            {
                var health = TryHealth(port);
                if (health != null)
                {
                    lock (Sync) _port = port;
                    return health;
                }
            }
            ResetPort();
            return null;
        }

        private static int ReadPortFile()
        {
            try
            {
                if (!File.Exists(PortFile)) return 0;
                string txt = File.ReadAllText(PortFile, Encoding.UTF8).Trim();
                int p;
                if (int.TryParse(txt, NumberStyles.Integer, CultureInfo.InvariantCulture, out p) && p > 0 && p < 65536) return p;
            }
            catch (Exception) { /* ignore */ }
            return 0;
        }

        private static Dictionary<string, object> TryHealth(int port)
        {
            try
            {
                string body = Request("GET", port, "/health", null, HealthTimeoutMs);
                var o = MiniJson.Parse(body) as Dictionary<string, object>;
                if (o != null && MiniJson.GetBool(o, "ok")) return o;
            }
            catch (Exception) { /* not reachable */ }
            return null;
        }

        /// <summary>Ensures a port is known (discovering if needed). Returns 0 if the app is not running.</summary>
        public static int EnsurePort()
        {
            int p = CurrentPort;
            if (p > 0) return p;
            Discover();
            return CurrentPort;
        }

        /// <summary>GET /scene?groups=… → raw JSON. groups null/empty = all. Throws on failure.</summary>
        public static string GetSceneJson(IList<string> groups)
        {
            int port = EnsurePort();
            if (port == 0) throw new BridgeUnavailableException();
            string path = "/scene";
            if (groups != null && groups.Count > 0)
                path += "?groups=" + Uri.EscapeDataString(string.Join(",", groups));
            try
            {
                return Request("GET", port, path, null, SceneTimeoutMs);
            }
            catch (WebException)
            {
                ResetPort();
                throw;
            }
        }

        /// <summary>GET /poll?host=revit&amp;after=seq → parsed object, or null when unreachable.</summary>
        public static Dictionary<string, object> Poll(long after)
        {
            int port = EnsurePort();
            if (port == 0) return null;
            try
            {
                string body = Request("GET", port, "/poll?host=revit&after=" + after.ToString(CultureInfo.InvariantCulture), null, SceneTimeoutMs);
                return MiniJson.Parse(body) as Dictionary<string, object>;
            }
            catch (Exception)
            {
                ResetPort();
                return null;
            }
        }

        /// <summary>POST /event with the given payload ("host":"revit" is added). Returns true on success.</summary>
        public static bool PostEvent(Dictionary<string, object> evt)
        {
            if (!evt.ContainsKey("host")) evt["host"] = "revit";
            int port = EnsurePort();
            if (port == 0) return false;
            try
            {
                Request("POST", port, "/event", MiniJson.Serialize(evt), EventTimeoutMs);
                return true;
            }
            catch (Exception)
            {
                ResetPort();
                return false;
            }
        }

        public static bool SendHello()
        {
            return PostEvent(new Dictionary<string, object>
            {
                { "host", "revit" },
                { "type", "hello" },
                { "product", Product },
                { "pluginVersion", PluginVersion },
            });
        }

        public static bool SendAck(long seq, bool ok, string message)
        {
            return PostEvent(new Dictionary<string, object>
            {
                { "host", "revit" },
                { "type", "ack" },
                { "seq", seq },
                { "ok", ok },
                { "message", message ?? "" },
            });
        }

        /// <summary>Reads the offline fallback %APPDATA%\ArchPlan\bridge\scene.json (UTF-8). Null if missing.</summary>
        public static string ReadSceneFile()
        {
            if (!File.Exists(SceneFile)) return null;
            return DecodeUtf8(File.ReadAllBytes(SceneFile));
        }

        public static string DecodeUtf8(byte[] bytes)
        {
            if (bytes == null || bytes.Length == 0) return string.Empty;
            int offset = (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF) ? 3 : 0;
            return new UTF8Encoding(false).GetString(bytes, offset, bytes.Length - offset);
        }

        private static string Request(string method, int port, string pathAndQuery, string jsonBody, int timeoutMs)
        {
            var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + pathAndQuery);
            req.Method = method;
            req.Proxy = null; // loopback only; avoid slow system proxy auto-detection
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.KeepAlive = false;
            req.Accept = "application/json";
            req.UserAgent = "ArchPlanBridge-Revit/" + PluginVersion;
            if (jsonBody != null)
            {
                byte[] data = new UTF8Encoding(false).GetBytes(jsonBody);
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = data.Length;
                using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
            }
            using (var resp = (HttpWebResponse)req.GetResponse())
            using (Stream rs = resp.GetResponseStream())
            using (var ms = new MemoryStream())
            {
                if (rs != null) rs.CopyTo(ms);
                return DecodeUtf8(ms.ToArray());
            }
        }
    }

    public sealed class BridgeUnavailableException : Exception
    {
        public BridgeUnavailableException()
            : base("ArchPlan Studio에 연결할 수 없습니다 (ArchPlan Studio is not running or the bridge is off).") { }
    }
}
