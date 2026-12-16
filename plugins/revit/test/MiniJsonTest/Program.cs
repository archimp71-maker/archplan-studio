using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using ArchPlan.Bridge;

class Program
{
    static int Main(string[] args)
    {
        string path = args.Length > 0 ? args[0] : Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../../sample_scene.json"));
        if (!File.Exists(path)) { Console.Error.WriteLine("Missing sample_scene.json: " + path); return 2; }
        string raw = File.ReadAllText(path, Encoding.UTF8);
        var obj = MiniJson.Parse(raw) as Dictionary<string, object>;
        if (obj == null) { Console.Error.WriteLine("Failed to parse root object"); return 1; }
        if (MiniJson.GetString(obj, "schema") != "archplan.scene/1") { Console.Error.WriteLine("Bad schema"); return 1; }
        var groups = MiniJson.GetArray(obj, "groups");
        if (groups == null || groups.Count != 6) { Console.Error.WriteLine("Expected 6 groups, got " + (groups == null ? -1 : groups.Count)); return 1; }
        // Round-trip
        string outJson = MiniJson.Serialize(obj);
        var obj2 = MiniJson.Parse(outJson) as Dictionary<string, object>;
        var groups2 = MiniJson.GetArray(obj2, "groups");
        if (groups2 == null || groups2.Count != 6) { Console.Error.WriteLine("Round-trip group count mismatch"); return 1; }
        var g0 = MiniJson.AsObject(groups2[0]);
        if (MiniJson.GetString(g0, "label") != "대지분석") { Console.Error.WriteLine("Korean round-trip mismatch: " + MiniJson.GetString(g0, "label")); return 1; }
        Console.WriteLine("MiniJsonTest PASSED: 6 groups, Korean round-trip OK, " + outJson.Length + " chars");
        return 0;
    }
}
