using System;
using System.Collections.Generic;
using System.Threading;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace ArchPlan.Bridge
{
    /// <summary>
    /// Live Link controller: polls GET /poll?host=revit&amp;after=seq every 2 s on a timer thread,
    /// then dispatches commands to Revit's single-threaded API context via ExternalEvent.
    /// </summary>
    public sealed class LiveLinkController : IExternalEventHandler
    {
        public const int PollIntervalMs = 2000;

        private readonly object _lock = new object();
        private readonly Queue<Dictionary<string, object>> _pending = new Queue<Dictionary<string, object>>();
        private ExternalEvent _externalEvent;
        private Timer _timer;
        private int _polling;
        private bool _enabled;
        private bool _helloSent;
        private long _lastSeq;
        private string _lastStatus = "꺼짐 (OFF)";

        public bool Enabled { get { lock (_lock) return _enabled; } }
        public string LastStatus { get { lock (_lock) return _lastStatus; } }

        public void Initialize()
        {
            if (_externalEvent == null)
                _externalEvent = ExternalEvent.Create(this);
        }

        public bool Toggle()
        {
            bool next;
            lock (_lock)
            {
                next = !_enabled;
                _enabled = next;
                _lastStatus = next ? "연결 대기 중..." : "꺼짐 (OFF)";
            }
            if (next)
            {
                _helloSent = false;
                if (_timer == null)
                    _timer = new Timer(OnTimerTick, null, 200, PollIntervalMs);
                else
                    _timer.Change(200, PollIntervalMs);
            }
            else
            {
                if (_timer != null) _timer.Change(Timeout.Infinite, Timeout.Infinite);
                lock (_lock) _pending.Clear();
            }
            return next;
        }

        public void Shutdown()
        {
            lock (_lock) _enabled = false;
            try
            {
                if (_timer != null) { _timer.Dispose(); _timer = null; }
            }
            catch (Exception) { /* ignore */ }
            try
            {
                if (_externalEvent != null) { _externalEvent.Dispose(); _externalEvent = null; }
            }
            catch (Exception) { /* ignore */ }
        }

        private void OnTimerTick(object state)
        {
            if (!Enabled) return;
            if (Interlocked.Exchange(ref _polling, 1) != 0) return;
            try
            {
                if (!_helloSent)
                {
                    if (BridgeClient.Discover() != null)
                    {
                        BridgeClient.SendHello();
                        _helloSent = true;
                    }
                }
                long after;
                lock (_lock) after = _lastSeq;
                var resp = BridgeClient.Poll(after);
                if (resp == null)
                {
                    lock (_lock) _lastStatus = "ArchPlan 대기 중...";
                    return;
                }
                lock (_lock) _lastStatus = "연결됨 (127.0.0.1:" + BridgeClient.CurrentPort + ")";
                var cmds = MiniJson.GetArray(resp, "commands");
                if (cmds == null || cmds.Count == 0) return;

                int added = 0;
                lock (_lock)
                {
                    foreach (object item in cmds)
                    {
                        var cmd = MiniJson.AsObject(item);
                        if (cmd == null) continue;
                        long seq = (long)MiniJson.GetDouble(cmd, "seq", 0);
                        if (seq > _lastSeq) _lastSeq = seq;
                        _pending.Enqueue(cmd);
                        added++;
                    }
                }
                if (added > 0 && _externalEvent != null)
                    _externalEvent.Raise();
            }
            catch (Exception)
            {
                // Never throw on a Timer thread.
            }
            finally
            {
                Interlocked.Exchange(ref _polling, 0);
            }
        }

        public void Execute(UIApplication app)
        {
            var batch = new List<Dictionary<string, object>>();
            lock (_lock)
            {
                while (_pending.Count > 0) batch.Add(_pending.Dequeue());
            }
            if (batch.Count == 0) return;

            UIDocument uidoc = app != null ? app.ActiveUIDocument : null;
            Document doc = uidoc != null ? uidoc.Document : null;

            foreach (var cmd in batch)
            {
                long seq = (long)MiniJson.GetDouble(cmd, "seq", 0);
                string action = MiniJson.GetString(cmd, "action", "build");
                var groups = SceneBuilder.ReadGroupList(MiniJson.Get(cmd, "groups"));
                bool clear = MiniJson.GetBool(cmd, "clear", true);

                if (action == "ping")
                {
                    BridgeClient.SendAck(seq, true, "pong (" + BridgeClient.Product + ")");
                    continue;
                }
                if (doc == null || doc.IsFamilyDocument)
                {
                    BridgeClient.SendAck(seq, false, "열린 프로젝트 문서가 없습니다 (No active project document)");
                    continue;
                }
                try
                {
                    if (action == "clear")
                    {
                        int n = SceneBuilder.Clear(doc, groups.Count > 0 ? (IEnumerable<string>)groups : SceneBuilder.AllGroups);
                        BridgeClient.SendAck(seq, true, "cleared " + n + " elements");
                    }
                    else
                    {
                        string json = BridgeClient.GetSceneJson(groups);
                        var scene = MiniJson.Parse(json) as Dictionary<string, object>;
                        if (scene == null)
                        {
                            BridgeClient.SendAck(seq, false, "invalid scene JSON");
                            continue;
                        }
                        var res = SceneBuilder.Build(doc, scene, groups, clear);
                        BridgeClient.SendAck(seq, true, res.Summary());
                    }
                }
                catch (Exception ex)
                {
                    BridgeClient.SendAck(seq, false, ex.Message);
                }
            }
        }

        public string GetName() => "ArchPlan Bridge Live Link";
    }
}
