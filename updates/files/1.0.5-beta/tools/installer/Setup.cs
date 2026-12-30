// KI Ultimate Setup: a Windows installer (WinForms, .NET Framework 4.x, which every Windows 10 / 11 PC has).
//
// It carries the game's files inside itself (an embedded zip made by build-installer.ps1), and on the player's PC:
//   1. copies the game to <install folder>\ki-ultimate,
//   2. finds and checks the player's MAME files (kinst.zip, kinst2.zip, kinst.chd, kinst2.chd, chdman.exe),
//   3. uses Node.js and Python if suitable ones are installed, otherwise downloads private copies into
//      <install folder>\runtime (nothing else on the PC is changed),
//   4. runs tools/release/build-data.js, which extracts everything into <install folder>\ki-arcade, with a progress bar,
//   5. checks the result with tools/release/manifest.js,
//   6. creates shortcuts and an entry in Settings > Apps (uninstall).
//
// Command line (also used for testing):
//   "KI Ultimate Setup.exe" /silent /dir=<folder> [/mame=<MAME folder>] [/kinstzip= /kinst2zip= /kinstchd= /kinst2chd= /chdman=]
//                           [/privateruntime] [/noshortcuts]        -> log in <folder>\install-log.txt, exit code 0 = ok
//   "KI Ultimate Setup.exe" /uninstall
//
// Build: tools/installer/build-installer.ps1 (csc.exe from the .NET Framework; C# 5).
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace KIUltimateSetup
{
    // ------------------------------------------------------------------------------------------------ the install work
    class Inputs
    {
        public string Dir, KinstZip, Kinst2Zip, KinstChd, Kinst2Chd, Chdman;
        public bool PrivateRuntime;
        public string GameDir { get { return Path.Combine(Dir, "ki-ultimate"); } }
        public string ClassicSetupMarker { get { return Path.Combine(GameDir, "classic-setup.pending"); } }
        public string DataDir { get { return Path.Combine(Dir, "ki-arcade"); } }
        public string RuntimeDir { get { return Path.Combine(Dir, "runtime"); } }
    }

    class Engine
    {
        public Action<string> Log = delegate { };
        public Action<string> Status = delegate { };
        public Action<double> Progress = delegate { };   // 0..1
        public string Error;
        volatile Process current;
        volatile bool cancelled;
        public string NodeExe, PythonExe;

        public void Cancel()
        {
            cancelled = true;
            Process p = current;
            if (p != null) { try { Process.Start(new ProcessStartInfo("taskkill", "/T /F /PID " + p.Id) { CreateNoWindow = true, UseShellExecute = false }).WaitForExit(10000); } catch { } }
        }

        public bool Run(Inputs inp)
        {
            try
            {
                Directory.CreateDirectory(inp.Dir);
                Status("Copying the game files"); Progress(0.0);
                ExtractPayload(inp.GameDir);
                if (cancelled) return Fail("Cancelled.");
                Progress(0.03);
                Status("Checking Node.js and Python");
                if (!Runtimes(inp)) return false;
                if (cancelled) return Fail("Cancelled.");
                Progress(0.08);
                if (GameFiles.Bundled) { Status("Unpacking the bundled arcade files"); GameFiles.ExtractBundled(inp, Log); }
                if (cancelled) return Fail("Cancelled.");
                // The Classic boards read their own arcade art and audio, so they can run while Ultimate assets build.
                if (!File.Exists(inp.ClassicSetupMarker) && !File.Exists(Path.Combine(inp.GameDir, "classic-setup.complete")))
                {
                    Status("Preparing KI1 and KI2 Arcade");
                    if (!Build(inp, true)) return false;
                    File.WriteAllText(inp.ClassicSetupMarker, "");
                }
                if (!Build(inp, false)) return false;
                Status("Checking the result"); Progress(0.96);
                if (!Verify(inp)) return false;
                string complete = Path.Combine(inp.GameDir, "classic-setup.complete");
                if (File.Exists(inp.ClassicSetupMarker))
                {
                    if (File.Exists(complete)) File.Delete(complete);
                    File.Move(inp.ClassicSetupMarker, complete);
                }
                if (GameFiles.Bundled) { try { Directory.Delete(Path.Combine(inp.Dir, "bundled-mame"), true); } catch { } }
                Progress(1.0); Status("Done");
                return true;
            }
            catch (Exception e) { return Fail(e.Message); }
        }

        bool Fail(string msg) { Error = msg; Log("!! " + msg); return false; }

        // ---- 1. the game files (embedded zip)
        void ExtractPayload(string dest)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("KIPayload.zip"))
            {
                if (s == null) throw new Exception("This setup program does not contain the game files (it was built without its payload).");
                using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    int n = 0;
                    foreach (ZipArchiveEntry e in zip.Entries)
                    {
                        if (e.FullName.EndsWith("/")) continue;
                        string target = Path.GetFullPath(Path.Combine(dest, e.FullName.Replace('/', '\\')));
                        if (!target.StartsWith(Path.GetFullPath(dest), StringComparison.OrdinalIgnoreCase)) continue;
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        e.ExtractToFile(target, true);
                        n++;
                    }
                    Log("Copied " + n + " game files to " + dest);
                }
            }
        }

        // ---- 2. Node.js and Python
        static string Find(string exe)
        {
            foreach (string d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
            {
                if (d.Trim().Length == 0) continue;
                try { string p = Path.Combine(d.Trim().Trim('"'), exe); if (File.Exists(p)) return p; } catch { }
            }
            return null;
        }

        public static string Capture(string exe, string args, int timeoutMs)
        {
            try
            {
                ProcessStartInfo si = new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
                using (Process p = Process.Start(si))
                {
                    string o = p.StandardOutput.ReadToEnd(); p.StandardError.ReadToEnd();
                    if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return null; }
                    return p.ExitCode == 0 ? o.Trim() : null;
                }
            }
            catch { return null; }
        }

        static bool NodeOk(string exe)
        {
            if (exe == null || !File.Exists(exe)) return false;
            string v = Capture(exe, "--version", 20000);
            if (v == null) return false;
            Match m = Regex.Match(v, @"v(\d+)\.");
            return m.Success && int.Parse(m.Groups[1].Value) >= 18;
        }

        static bool PythonOk(string exe)
        {
            if (exe == null || !File.Exists(exe)) return false;
            string v = Capture(exe, "-c \"import sys, PIL, numpy; print(sys.version_info[0]*100+sys.version_info[1])\"", 60000);
            int n; return v != null && int.TryParse(v.Split('\n').Last().Trim(), out n) && n >= 310;
        }

        bool Runtimes(Inputs inp)
        {
            string privNode = Path.Combine(inp.RuntimeDir, "node", "node.exe"), privPy = Path.Combine(inp.RuntimeDir, "python", "tools", "python.exe");
            NodeExe = NodeOk(privNode) ? privNode : null;
            if (NodeExe == null && !inp.PrivateRuntime)
                foreach (string c in new[] { Find("node.exe"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe") })
                    if (NodeOk(c)) { NodeExe = c; break; }
            PythonExe = PythonOk(privPy) ? privPy : null;
            if (PythonExe == null && !inp.PrivateRuntime)
            {
                List<string> cands = new List<string> { Find("python.exe") };
                string progs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Python");
                if (Directory.Exists(progs)) cands.AddRange(Directory.GetDirectories(progs, "Python3*").OrderByDescending(d => d).Select(d => Path.Combine(d, "python.exe")));
                foreach (string c in cands) if (PythonOk(c)) { PythonExe = c; break; }
            }
            if (NodeExe == null) { Status("Downloading Node.js (about 30 MB)"); if (!GetNode(inp, privNode)) return false; }
            if (PythonExe == null) { Status("Downloading Python (about 60 MB with its image packages)"); if (!GetPython(inp, privPy)) return false; }
            Log("Node.js: " + NodeExe + " (" + Capture(NodeExe, "--version", 20000) + ")");
            Log("Python: " + PythonExe);
            return true;
        }

        static WebClient Web()
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)12288;   // TLS 1.2 / 1.3
            WebClient w = new WebClient(); w.Headers[HttpRequestHeader.UserAgent] = "KI-Ultimate-Setup"; return w;
        }

        bool GetNode(Inputs inp, string target)
        {
            try
            {
                string version = null;
                JavaScriptSerializer js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
                using (WebClient w = Web())
                {
                    object[] list = (object[])js.DeserializeObject(w.DownloadString("https://nodejs.org/dist/index.json"));
                    foreach (Dictionary<string, object> r in list)
                    {
                        object lts = r["lts"]; object[] files = (object[])r["files"];
                        if (lts is bool) continue;
                        if (!files.Contains("win-x64-zip")) continue;
                        version = (string)r["version"]; break;
                    }
                    if (version == null) return Fail("Could not find a Node.js download on nodejs.org.");
                    string zip = Path.Combine(inp.RuntimeDir, "node.zip"), name = "node-" + version + "-win-x64";
                    Directory.CreateDirectory(inp.RuntimeDir);
                    Log("Downloading Node.js " + version);
                    w.DownloadFile("https://nodejs.org/dist/" + version + "/" + name + ".zip", zip);
                    // only node.exe (and its licence) is needed: the zip's npm folders are deep enough to pass
                    // Windows' 260-character path limit
                    string dest = Path.GetDirectoryName(target);
                    if (Directory.Exists(dest)) Directory.Delete(dest, true);
                    Directory.CreateDirectory(dest);
                    using (ZipArchive z = ZipFile.OpenRead(zip))
                        foreach (string f in new[] { "node.exe", "LICENSE" })
                        {
                            ZipArchiveEntry e = z.GetEntry(name + "/" + f);
                            if (e != null) e.ExtractToFile(Path.Combine(dest, f), true);
                        }
                    File.Delete(zip);
                }
                if (!NodeOk(target)) return Fail("The downloaded Node.js does not run.");
                NodeExe = target; return true;
            }
            catch (Exception e) { return Fail("Could not download Node.js (" + e.Message + "). Check the internet connection, or install Node.js 18+ from nodejs.org, then run setup again."); }
        }

        bool GetPython(Inputs inp, string target)
        {
            try
            {
                string pyRoot = Path.GetDirectoryName(Path.GetDirectoryName(target));
                if (!File.Exists(target))
                {
                    JavaScriptSerializer js = new JavaScriptSerializer();
                    using (WebClient w = Web())
                    {
                        // the official CPython build published on nuget.org (a plain zip with python.exe, the standard library and pip)
                        Dictionary<string, object> idx = (Dictionary<string, object>)js.DeserializeObject(w.DownloadString("https://api.nuget.org/v3-flatcontainer/python/index.json"));
                        string version = ((object[])idx["versions"]).Cast<string>().Where(v => Regex.IsMatch(v, @"^3\.12\.\d+$")).OrderBy(v => int.Parse(v.Split('.')[2])).LastOrDefault();
                        if (version == null) return Fail("Could not find a Python download on nuget.org.");
                        string pkg = Path.Combine(inp.RuntimeDir, "python.zip");
                        Directory.CreateDirectory(inp.RuntimeDir);
                        Log("Downloading Python " + version);
                        w.DownloadFile("https://api.nuget.org/v3-flatcontainer/python/" + version + "/python." + version + ".nupkg", pkg);
                        if (Directory.Exists(pyRoot)) Directory.Delete(pyRoot, true);
                        ZipFile.ExtractToDirectory(pkg, pyRoot);
                        File.Delete(pkg);
                    }
                }
                if (Capture(target, "-m pip --version", 60000) == null) RunTool(target, "-m ensurepip --default-pip", null, "pip");
                Log("Installing the Python image packages (pillow, numpy)");
                if (RunTool(target, "-m pip install --disable-pip-version-check --no-warn-script-location pillow numpy", null, "pip") != 0)
                    return Fail("Could not install pillow and numpy into the private Python (check the internet connection).");
                if (!PythonOk(target)) return Fail("The downloaded Python does not run.");
                PythonExe = target; return true;
            }
            catch (Exception e) { return Fail("Could not download Python (" + e.Message + "). Check the internet connection, or install Python 3.10+ from python.org, then run setup again."); }
        }

        // ---- 3. the build
        int RunTool(string exe, string args, string cwd, string tag, Action<string> onLine = null)
        {
            ProcessStartInfo si = new ProcessStartInfo(exe, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true, StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8 };
            if (cwd != null) si.WorkingDirectory = cwd;
            string extraPath = "";
            if (NodeExe != null) extraPath += Path.GetDirectoryName(NodeExe) + ";";
            if (PythonExe != null) extraPath += Path.GetDirectoryName(PythonExe) + ";" + Path.Combine(Path.GetDirectoryName(PythonExe), "Scripts") + ";";
            si.EnvironmentVariables["PATH"] = extraPath + Environment.GetEnvironmentVariable("PATH");
            si.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8"; si.EnvironmentVariables["PYTHONUTF8"] = "1";
            if (PythonExe != null) si.EnvironmentVariables["KI_PYTHON"] = PythonExe;
            using (Process p = new Process { StartInfo = si })
            {
                DataReceivedEventHandler h = (s, e) => { if (e.Data == null) return; Log(e.Data); if (onLine != null) onLine(e.Data); };
                p.OutputDataReceived += h; p.ErrorDataReceived += h;
                p.Start(); current = p;
                p.BeginOutputReadLine(); p.BeginErrorReadLine();
                p.WaitForExit(); current = null;
                return p.ExitCode;
            }
        }

        public static string Q(string s)
        {
            if (s.Length > 0 && s.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return s;
            StringBuilder b = new StringBuilder("\""); int slashes = 0;
            foreach (char c in s)
            {
                if (c == '\\') { slashes++; continue; }
                if (c == '"') { b.Append('\\', slashes * 2 + 1); b.Append('"'); }
                else { b.Append('\\', slashes); b.Append(c); }
                slashes = 0;
            }
            b.Append('\\', slashes * 2); b.Append('"'); return b.ToString();
        }

        bool Build(Inputs inp, bool classicOnly)
        {
            string script = Path.Combine(inp.GameDir, "tools", "release", "build-data.js");
            string list = Capture(NodeExe, Q(script) + " --list", 120000) ?? "";
            List<string> ids = new List<string>(); HashSet<string> done = new HashSet<string>();
            Dictionary<string, string> titles = new Dictionary<string, string>();
            foreach (string line in list.Split('\n'))
            {
                Match m = Regex.Match(line, @"^  (\S+)\s+(.*?)(\s+\[done\])?\s*$");
                if (!m.Success) continue;
                ids.Add(m.Groups[1].Value); titles[m.Groups[1].Value] = m.Groups[2].Value;
                if (m.Groups[3].Success) done.Add(m.Groups[1].Value);
            }
            int total = Math.Max(1, ids.Count);
            string args = Q(script) + " --python " + Q(PythonExe);
            if (inp.KinstZip != null) args += " --kinst-zip " + Q(inp.KinstZip);
            if (inp.Kinst2Zip != null) args += " --kinst2-zip " + Q(inp.Kinst2Zip);
            if (inp.KinstChd != null) args += " --kinst-chd " + Q(inp.KinstChd);
            if (inp.Kinst2Chd != null) args += " --kinst2-chd " + Q(inp.Kinst2Chd);
            if (inp.Chdman != null) args += " --chdman " + Q(inp.Chdman);
            if (classicOnly) args += " --only tools,roms,disk,unpack,attract,recomp,dcs";
            Log("Building the game data (" + total + " steps; " + done.Count + " already done). The first install takes 30 to 90 minutes.");
            string failure = null;
            Action<string> onLine = line =>
            {
                // build-data.js runs independent steps at the same time and reports ".. progress: <done>/<steps> done; running: a, b"
                Match m = Regex.Match(line, @"^\.\. progress: (\d+)/(\d+) done(?:; running: (.*))?$");
                if (m.Success)
                {
                    int n = int.Parse(m.Groups[1].Value), of = Math.Max(1, int.Parse(m.Groups[2].Value));
                    Progress(classicOnly ? 0.08 : 0.08 + 0.88 * n / of);
                    string[] now = m.Groups[3].Success ? m.Groups[3].Value.Split(new[] { ", " }, StringSplitOptions.RemoveEmptyEntries) : new string[0];
                    string first = now.Length == 0 ? null : (titles.ContainsKey(now[0]) ? titles[now[0]] : now[0]);
                    if (classicOnly) { Status("Preparing KI1 and KI2 Arcade" + (first == null ? "" : ": " + first)); return; }
                    Status(n + " of " + of + " steps done" + (first == null ? "" : ": " + first + (now.Length > 1 ? " and " + (now.Length - 1) + " more" : "")));
                }
                if (line.StartsWith("!! ") && failure == null) failure = line.Substring(3);
            };
            int code = RunTool(NodeExe, args, inp.GameDir, "build", onLine);
            if (cancelled) return Fail("Cancelled. Run setup again to continue where it stopped.");
            if (code != 0) return Fail("The build stopped: " + (failure ?? ("exit code " + code)) + ". Run setup again to continue where it stopped; the full log is in " + Path.Combine(inp.DataDir, "build-log.txt") + ".");
            return true;
        }

        bool Verify(Inputs inp)
        {
            List<string> problems = new List<string>();
            int code = RunTool(NodeExe, Q(Path.Combine(inp.GameDir, "tools", "release", "manifest.js")) + " verify", inp.GameDir, "verify",
                line => { if (line.StartsWith("MISSING") || line.StartsWith("HASH DIFFERS")) problems.Add(line); });
            if (code != 0)
                return Fail("The extracted data is incomplete (" + problems.Count + " problem(s)), e.g. " + (problems.Count > 0 ? problems[0] : "see the log") + ". Run setup again to rebuild what is missing.");
            Log("Every expected file is present.");
            return true;
        }
    }

    // ------------------------------------------------------------------------------------------------ the player's files
    static class GameFiles
    {
        // A private build (build-installer.ps1 -WithGameFiles) carries the five MAME files itself (KIGameFiles.zip).
        public static bool Bundled { get { using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("KIGameFiles.zip")) return s != null; } }

        // Unpacks the bundled files into the install folder (bundled-mame) and points the inputs at them (kept until the build succeeds).
        public static void ExtractBundled(Inputs inp, Action<string> log)
        {
            string dest = Path.Combine(inp.Dir, "bundled-mame");
            string states = Path.Combine(inp.DataDir, "out", "state");
            Directory.CreateDirectory(dest);
            int snapshots = 0;
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("KIGameFiles.zip"))
            using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    string name = Path.GetFileName(e.FullName); if (name.Length == 0) continue;
                    if (e.FullName.StartsWith("state/"))
                    {
                        // the developer's board snapshots: the build uses them instead of capturing its own (kept if present)
                        Directory.CreateDirectory(states);
                        string snap = Path.Combine(states, name);
                        if (!File.Exists(snap)) { e.ExtractToFile(snap, false); snapshots++; }
                        continue;
                    }
                    string target = Path.Combine(dest, name);
                    if (!File.Exists(target) || new FileInfo(target).Length != e.Length) e.ExtractToFile(target, true);
                }
            if (snapshots > 0) log("Placed " + snapshots + " bundled board snapshots in " + states);
            inp.KinstZip = Path.Combine(dest, "kinst.zip"); inp.Kinst2Zip = Path.Combine(dest, "kinst2.zip");
            inp.KinstChd = Path.Combine(dest, "kinst.chd"); inp.Kinst2Chd = Path.Combine(dest, "kinst2.chd"); inp.Chdman = Path.Combine(dest, "chdman.exe");
            log("Using the arcade files bundled with this setup (" + dest + ")");
        }

        public static readonly string[] KinstFiles = { "ki-l15d.u98", "u10-l1", "u11-l1", "u12-l1", "u13-l1", "u33-l1", "u34-l1", "u35-l1", "u36-l1" };
        public static readonly string[] Kinst2Files = { "ki2-l14.u98", "ki2_l1.u10", "ki2_l1.u11", "ki2_l1.u12", "ki2_l1.u13", "ki2_l1.u33", "ki2_l1.u34", "ki2_l1.u35", "ki2_l1.u36" };

        // null = fine, otherwise what is wrong
        public static string CheckZip(string path, string[] files, string what)
        {
            if (string.IsNullOrEmpty(path)) return "not selected";
            if (!File.Exists(path)) return "file not found";
            try
            {
                using (ZipArchive z = ZipFile.OpenRead(path))
                {
                    Dictionary<string, long> have = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
                    foreach (ZipArchiveEntry e in z.Entries) have[e.FullName] = e.Length;
                    List<string> missing = files.Where(f => !have.ContainsKey(f) || have[f] != 524288).ToList();
                    if (missing.Count > 0) return "not the " + what + " set (missing " + string.Join(", ", missing.Take(3)) + (missing.Count > 3 ? ", ..." : "") + ")";
                }
            }
            catch (Exception e) { return "cannot read it as a zip file (" + e.Message + ")"; }
            return null;
        }

        public static string CheckChd(string path)
        {
            if (string.IsNullOrEmpty(path)) return "not selected";
            if (!File.Exists(path)) return "file not found";
            try
            {
                byte[] h = new byte[8];
                using (FileStream f = File.OpenRead(path)) { if (f.Read(h, 0, 8) != 8) return "too small"; }
                if (Encoding.ASCII.GetString(h) != "MComprHD") return "not a CHD image";
            }
            catch (Exception e) { return e.Message; }
            return null;
        }

        public static string CheckChdman(string path)
        {
            if (string.IsNullOrEmpty(path)) return "not selected";
            if (!File.Exists(path)) return "file not found";
            if (!Path.GetFileName(path).ToLowerInvariant().StartsWith("chdman")) return "this is not chdman.exe";
            return null;
        }

        static string First(params string[] paths) { foreach (string p in paths) if (File.Exists(p)) return p; return null; }

        public static void FromFolder(string dir, Inputs inp)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            Func<string, string> J = s => Path.Combine(dir, s);
            if (inp.KinstZip == null) inp.KinstZip = First(J(@"roms\kinst.zip"), J("kinst.zip"));
            if (inp.Kinst2Zip == null) inp.Kinst2Zip = First(J(@"roms\kinst2.zip"), J("kinst2.zip"));
            if (inp.KinstChd == null) inp.KinstChd = First(J(@"roms\kinst\kinst.chd"), J(@"chds\kinst\kinst.chd"), J(@"chds\kinst.chd"), J(@"kinst\kinst.chd"), J("kinst.chd"));
            if (inp.Kinst2Chd == null) inp.Kinst2Chd = First(J(@"roms\kinst2\kinst2.chd"), J(@"chds\kinst2\kinst2.chd"), J(@"chds\kinst2.chd"), J(@"kinst2\kinst2.chd"), J("kinst2.chd"));
            if (inp.Chdman == null) inp.Chdman = First(J("chdman.exe"), J(@"..\chdman.exe"));
        }

        public static string[] Guesses()
        {
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            List<string> g = new List<string> { @"C:\MAME", @"D:\MAME", Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "MAME"), Path.Combine(home, "MAME"), Path.Combine(home, @"Downloads\MAME"), Path.Combine(home, @"Desktop\MAME"), Path.Combine(home, @"Documents\MAME") };
            string here = Path.GetDirectoryName(Application.ExecutablePath);
            g.Add(Path.Combine(here, "MAME")); g.Add(Path.Combine(here, "KIMAME")); g.Add(Path.Combine(Path.GetDirectoryName(here) ?? here, "KIMAME"));
            return g.ToArray();
        }
    }

    // ------------------------------------------------------------------------------------------------ shortcuts, uninstall
    static class System2
    {
        const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\KIUltimate";

        public static void Shortcut(string lnk, string target, string workDir, string icon, string desc)
        {
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(t);
            object s = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
            Type st = s.GetType();
            st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, s, new object[] { target });
            st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, s, new object[] { workDir });
            st.InvokeMember("Description", BindingFlags.SetProperty, null, s, new object[] { desc });
            if (icon != null && File.Exists(icon)) st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, s, new object[] { icon + ",0" });
            st.InvokeMember("Save", BindingFlags.InvokeMethod, null, s, null);
        }

        public static string DesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "KI Ultimate.lnk"); } }
        public static string StartLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "KI Ultimate.lnk"); } }

        public static string DadDesktopLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Dad Fighter.lnk"); } }
        public static string DadStartLink { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Dad Fighter.lnk"); } }

        // Play Dad Fighter.bat: Dad Fighter on its own (no arcade data needed), also while the build is still running
        public static string DadLauncher(Inputs inp) { return Path.Combine(inp.GameDir, "Play Dad Fighter.bat"); }
        public static void PlayDadFighter(Inputs inp) { Process.Start(new ProcessStartInfo(DadLauncher(inp)) { WorkingDirectory = inp.GameDir, UseShellExecute = true }); }

        // KI Ultimate.exe (Launcher.cs): the game in its own Edge / Chrome app window; the .bat if an older payload lacks it
        public static string Player(Inputs inp) { string exe = Path.Combine(inp.GameDir, "KI Ultimate.exe"); return File.Exists(exe) ? exe : Path.Combine(inp.GameDir, "Play KI Ultimate.bat"); }
        public static void Finish(Inputs inp, bool desktop, bool start, bool dad = true)
        {
            string play = Player(inp), icon = Path.Combine(inp.GameDir, @"tools\installer\ki.ico");
            if (desktop) Shortcut(DesktopLink, play, inp.GameDir, icon, "Play KI Ultimate");
            if (start) Shortcut(StartLink, play, inp.GameDir, icon, "Play KI Ultimate");
            if (dad && File.Exists(DadLauncher(inp)))
            {
                if (desktop) Shortcut(DadDesktopLink, DadLauncher(inp), inp.GameDir, icon, "Play Dad Fighter");
                if (start) Shortcut(DadStartLink, DadLauncher(inp), inp.GameDir, icon, "Play Dad Fighter");
            }
            // keep a copy of this program in the install folder for Settings > Apps > Uninstall (and repairs)
            string self = Application.ExecutablePath, copy = Path.Combine(inp.Dir, "KI Ultimate Setup.exe");
            if (!string.Equals(Path.GetFullPath(self), Path.GetFullPath(copy), StringComparison.OrdinalIgnoreCase)) File.Copy(self, copy, true);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                k.SetValue("DisplayName", "KI Ultimate");
                k.SetValue("Publisher", "KI Ultimate contributors");
                k.SetValue("InstallLocation", inp.Dir);
                k.SetValue("DisplayIcon", File.Exists(icon) ? icon : copy);
                k.SetValue("UninstallString", "\"" + copy + "\" /uninstall");
                k.SetValue("ModifyPath", "\"" + copy + "\"");
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                k.SetValue("EstimatedSize", 4000000, RegistryValueKind.DWord);
            }
        }

        public static string InstalledDir()
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(UninstallKey)) { return k == null ? null : k.GetValue("InstallLocation") as string; }
        }

        public static int Uninstall(bool silent)
        {
            string dir = InstalledDir();
            if (dir == null) { if (!silent) MessageBox.Show("KI Ultimate is not installed.", "KI Ultimate"); return 1; }
            if (!silent && MessageBox.Show("Remove KI Ultimate from " + dir + "?\n\nThis deletes the game, the data extracted from your arcade files and the private Node.js / Python copies (the ki-ultimate, ki-arcade and runtime folders), and the shortcuts. Your MAME files are not touched.",
                "Uninstall KI Ultimate", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 1;
            foreach (string sub in new[] { "ki-ultimate", "ki-arcade", "runtime", "bundled-mame" })
            { string p = Path.Combine(dir, sub); try { if (Directory.Exists(p)) Directory.Delete(p, true); } catch { } }
            foreach (string f in new[] { DesktopLink, StartLink, DadDesktopLink, DadStartLink, Path.Combine(dir, "install-log.txt") }) { try { File.Delete(f); } catch { } }
            Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
            // this program cannot delete itself while running: a short-lived cmd does it, then removes the folder if empty
            string exe = Path.Combine(dir, "KI Ultimate Setup.exe");
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 > nul & del /f /q " + Engine.Q(exe) + " & rmdir " + Engine.Q(dir)) { CreateNoWindow = true, UseShellExecute = false });
            if (!silent) MessageBox.Show("KI Ultimate was removed.", "KI Ultimate");
            return 0;
        }
    }

    // ------------------------------------------------------------------------------------------------ the wizard
    sealed class SetupErrorDialog : Form
    {
        const string BugReportsUrl = "https://kiultimate.com/ki-ultimate/bugs";

        public SetupErrorDialog(string summary, string error)
        {
            Text = summary;
            StartPosition = FormStartPosition.CenterParent;
            ShowInTaskbar = false;
            MinimizeBox = false;
            ClientSize = new Size(650, 390);
            MinimumSize = new Size(510, 300);
            AutoScaleMode = AutoScaleMode.Font;

            var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Padding = new Padding(14) };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 48));
            layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            var hint = new Label {
                Dock = DockStyle.Fill,
                Text = "If you report this problem, copy the details below and paste them into your bug report."
            };
            var details = new TextBox {
                Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, WordWrap = true, ScrollBars = ScrollBars.Vertical,
                Text = summary + "\r\n\r\n" + error.Replace("\r\n", "\n").Replace("\r", "\n").Replace("\n", "\r\n")
            };
            var buttons = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, Padding = new Padding(0, 8, 0, 0) };
            var copy = new Button { Text = "Copy details", AutoSize = true };
            var report = new Button { Text = "Open Bug Reports", AutoSize = true };
            var close = new Button { Text = "Close", AutoSize = true, DialogResult = DialogResult.Cancel };
            copy.Click += (sender, args) =>
            {
                try
                {
                    Clipboard.SetDataObject(details.Text, true, 5, 100);
                    hint.Text = "Details copied. Open Bug Reports and paste them into your report.";
                }
                catch (System.Runtime.InteropServices.ExternalException)
                {
                    details.Focus();
                    details.SelectAll();
                    hint.Text = "The clipboard is busy. Press Ctrl+C to copy the selected details.";
                }
            };
            report.Click += (sender, args) =>
            {
                try { Process.Start(new ProcessStartInfo(BugReportsUrl) { UseShellExecute = true }); }
                catch (System.ComponentModel.Win32Exception)
                {
                    hint.Text = "Could not open a browser. Visit " + BugReportsUrl;
                }
            };
            buttons.Controls.AddRange(new Control[] { copy, report, close });
            layout.Controls.Add(hint, 0, 0);
            layout.Controls.Add(details, 0, 1);
            layout.Controls.Add(buttons, 0, 2);
            Controls.Add(layout);
            CancelButton = close;
            ActiveControl = close;
        }
    }

    class Wizard : Form
    {
        readonly Inputs inp = new Inputs();
        readonly Engine engine = new Engine();
        readonly Label title = new Label(), subtitle = new Label();
        readonly Panel body = new Panel();
        readonly Button back = new Button(), next = new Button(), cancel = new Button();
        int page;
        bool installing, installed;

        // page widgets
        TextBox dirBox; Label dirInfo;
        TextBox mameBox; readonly TextBox[] fileBoxes = new TextBox[5]; readonly Button[] fileState = new Button[5];
        readonly string[] fileErrors = new string[5];
        ProgressBar bar; Label stepLabel, timeLabel; TextBox logBox;
        CheckBox desktopBox, startBox, launchBox, dadBox;
        Button dadButton, classicButton, installErrorButton;
        Process classicPlayer;
        readonly ConcurrentQueue<string> lines = new ConcurrentQueue<string>();
        string status = ""; double progress; DateTime started;
        System.Windows.Forms.Timer timer;

        static readonly string[] FileNames = { "kinst.zip", "kinst2.zip", "kinst.chd", "kinst2.chd", "chdman.exe" };
        static readonly string[] FileHelp = { "Killer Instinct v1.5d ROM set", "Killer Instinct 2 v1.4 ROM set", "Killer Instinct hard-disk image", "Killer Instinct 2 hard-disk image", "from any MAME release" };

        public Wizard()
        {
            Text = "KI Ultimate Setup";
            Font = new Font("Segoe UI", 9.5f);
            ClientSize = new Size(760, 540);
            FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen;
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            AutoScaleMode = AutoScaleMode.None;   // fixed 96-DPI layout; Windows scales the window (see app.manifest)

            Panel head = new Panel { Dock = DockStyle.Top, Height = 74, BackColor = Color.FromArgb(24, 18, 40) };
            title.SetBounds(20, 12, 720, 30); title.Font = new Font("Segoe UI Semibold", 15f); title.ForeColor = Color.FromArgb(255, 200, 80);
            subtitle.SetBounds(22, 44, 720, 22); subtitle.ForeColor = Color.Gainsboro;
            head.Controls.Add(title); head.Controls.Add(subtitle);
            Panel foot = new Panel { Dock = DockStyle.Bottom, Height = 52 };
            foot.Paint += (s, e) => e.Graphics.DrawLine(SystemPens.ControlDark, 0, 0, foot.Width, 0);
            back.Text = "< Back"; next.Text = "Next >"; cancel.Text = "Cancel";
            back.SetBounds(440, 12, 96, 30); next.SetBounds(542, 12, 96, 30); cancel.SetBounds(650, 12, 96, 30);
            foot.Controls.AddRange(new Control[] { back, next, cancel });
            body.Dock = DockStyle.Fill; body.Padding = new Padding(24, 16, 24, 8);
            Controls.Add(body); Controls.Add(foot); Controls.Add(head);
            back.Click += (s, e) => Show(page - 1);
            next.Click += (s, e) => Next();
            cancel.Click += (s, e) => Close();
            FormClosing += OnClosing;
            AcceptButton = next;

            string prev = System2.InstalledDir();
            inp.Dir = prev ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "KI Ultimate");
            Show(0);
        }

        void OnClosing(object s, FormClosingEventArgs e)
        {
            if (installing)
            {
                if (MessageBox.Show(this, "Stop the installation? You can run setup again later and it continues where it stopped.", "KI Ultimate Setup", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) { e.Cancel = true; return; }
                engine.Cancel();
            }
        }

        void ShowError(string summary, string details)
        {
            using (var dialog = new SetupErrorDialog(summary, details)) dialog.ShowDialog(this);
        }

        Label Text1(string text, int y, int h = 60)
        {
            Label l = new Label { Text = text, AutoSize = false }; l.SetBounds(24, y, 710, h); body.Controls.Add(l); return l;
        }

        void Show(int p)
        {
            page = p; body.Controls.Clear();
            back.Enabled = p > 0 && p < 3; next.Enabled = true; cancel.Enabled = true; next.Text = "Next >"; cancel.Text = "Cancel";
            if (p == 0) PageWelcome(); else if (p == 1) PageFolder(); else if (p == 2) PageFiles(); else if (p == 3) PageInstall(); else PageDone();
        }

        void PageWelcome()
        {
            title.Text = "Welcome to KI Ultimate"; subtitle.Text = "Killer Instinct and Killer Instinct 2, arcade-accurate, in one engine.";
            if (GameFiles.Bundled)
            {
                Text1("PRIVATE TEST BUILD. This setup already contains the arcade files it needs: no MAME files to find. " +
                      "It installs KI Ultimate and builds the game data from them.", 10, 46);
                Text1("You will need:\n" +
                      "   •  about 5 GB of free disk space, and 30 to 90 minutes for the first build\n" +
                      "   •  an internet connection only if Node.js or Python have to be downloaded\n\n" +
                      "Please do not pass this setup on: it carries files from the original games.", 64, 100);
                Text1("Killer Instinct is a trademark of Microsoft. This is an unofficial fan project, not affiliated with or endorsed by " +
                      "Microsoft, Rare, Nintendo, Midway, Double Helix or Iron Galaxy.", 200, 46).ForeColor = Color.DimGray;
                Text1("Click Next to continue.", 270, 24);
                return;
            }
            Text1("This program installs KI Ultimate and builds its game data from YOUR OWN copies of the two arcade games. " +
                  "Nothing from the original games is included or downloaded: you need the MAME files of both games.", 10, 46);
            Text1("You will need:\n" +
                  "   •  kinst.zip and kinst2.zip   (the MAME ROM sets: Killer Instinct v1.5d, Killer Instinct 2 v1.4)\n" +
                  "   •  kinst.chd and kinst2.chd   (their hard-disk images)\n" +
                  "   •  chdman.exe                    (comes with every MAME release)\n" +
                  "   •  about 5 GB of free disk space, and 30 to 90 minutes for the first build\n" +
                  "   •  an internet connection only if Node.js or Python have to be downloaded", 64, 120);
            Text1("Killer Instinct is a trademark of Microsoft. This is an unofficial fan project, not affiliated with or endorsed by " +
                  "Microsoft, Rare, Nintendo, Midway, Double Helix or Iron Galaxy.", 200, 46).ForeColor = Color.DimGray;
            Text1("Click Next to continue.", 270, 24);
        }

        void PageFolder()
        {
            title.Text = "Install location"; subtitle.Text = "Where KI Ultimate and its extracted data will live.";
            Text1("Setup creates these folders inside the folder you choose:\n" +
                  "   ki-ultimate  (the game)\n" +
                  "   ki-arcade  (the data built from your arcade files, about 3 GB)\n" +
                  "   runtime  (only if Node.js or Python are downloaded)", 10, 78);
            dirBox = new TextBox { Text = inp.Dir }; dirBox.SetBounds(24, 96, 590, 26); body.Controls.Add(dirBox);
            Button b = new Button { Text = "Browse..." }; b.SetBounds(624, 94, 104, 30); body.Controls.Add(b);
            b.Click += (s, e) => { using (FolderBrowserDialog d = new FolderBrowserDialog { Description = "Choose the folder to install KI Ultimate into", SelectedPath = dirBox.Text }) if (d.ShowDialog(this) == DialogResult.OK) dirBox.Text = Path.Combine(d.SelectedPath, "KI Ultimate"); };
            dirInfo = Text1("", 134, 110);
            dirBox.TextChanged += (s, e) => DirInfo(); DirInfo();
        }

        void DirInfo()
        {
            try
            {
                string d = Path.GetFullPath(dirBox.Text);
                DriveInfo drive = new DriveInfo(Path.GetPathRoot(d));
                double free = drive.AvailableFreeSpace / 1e9;
                bool existing = Directory.Exists(Path.Combine(d, "ki-arcade"));
                dirInfo.Text = "Free space on " + drive.Name + ": " + free.ToString("0.0") + " GB" + (free < 5 ? "   (at least 5 GB is recommended)" : "") +
                    (d.Length > 100 ? "\nThis path is long: Windows limits paths to 260 characters, so a shorter folder (e.g. C:\\KI Ultimate) is safer." : "") +
                    (existing ? "\nThis folder already has KI Ultimate data: setup checks it, keeps what is complete and rebuilds the rest." : "");
                dirInfo.ForeColor = free < 5 ? Color.Firebrick : Color.DimGray;
                next.Enabled = true;
            }
            catch { dirInfo.Text = "This is not a valid folder."; dirInfo.ForeColor = Color.Firebrick; next.Enabled = false; }
        }

        void PageFiles()
        {
            title.Text = "Your arcade files"; subtitle.Text = "Point setup at your MAME files for Killer Instinct and Killer Instinct 2.";
            Text1("Pick your MAME folder and setup finds the files in it (in roms\\ and chds\\), or choose each file below.", 6, 22);
            mameBox = new TextBox(); mameBox.SetBounds(24, 32, 590, 26); body.Controls.Add(mameBox);
            Button mb = new Button { Text = "MAME folder..." }; mb.SetBounds(624, 30, 104, 30); body.Controls.Add(mb);
            mb.Click += (s, e) =>
            {
                using (FolderBrowserDialog d = new FolderBrowserDialog { Description = "Select your MAME folder (the one with roms\\kinst.zip, kinst2.zip and the .chd files)" })
                    if (d.ShowDialog(this) == DialogResult.OK) { mameBox.Text = d.SelectedPath; Inputs t = Collect(); t.KinstZip = t.Kinst2Zip = t.KinstChd = t.Kinst2Chd = t.Chdman = null; GameFiles.FromFolder(d.SelectedPath, t); Fill(t, true); }
            };
            for (int i = 0; i < 5; i++)
            {
                int y = 80 + i * 56, k = i;
                Label n = new Label { Text = FileNames[i] + "  (" + FileHelp[i] + ")", AutoSize = false }; n.SetBounds(24, y, 600, 20); body.Controls.Add(n);
                fileBoxes[i] = new TextBox(); fileBoxes[i].SetBounds(24, y + 21, 480, 26); body.Controls.Add(fileBoxes[i]);
                Button b = new Button { Text = "Browse..." }; b.SetBounds(512, y + 19, 90, 30); body.Controls.Add(b);
                fileState[i] = new Button(); fileState[i].SetBounds(610, y + 19, 130, 30); body.Controls.Add(fileState[i]);
                fileState[i].Click += (s, e) => {
                    if (fileErrors[k] != null) ShowError(FileNames[k] + " could not be validated", fileErrors[k]);
                };
                b.Click += (s, e) =>
                {
                    string ext = Path.GetExtension(FileNames[k]);
                    using (OpenFileDialog d = new OpenFileDialog { Title = "Select " + FileNames[k] + " (" + FileHelp[k] + ")", Filter = FileNames[k] + "|" + FileNames[k] + "|*" + ext + "|*" + ext + "|All files|*.*" })
                        if (d.ShowDialog(this) == DialogResult.OK) fileBoxes[k].Text = d.FileName;
                };
                fileBoxes[i].TextChanged += (s, e) => CheckFiles();
            }
            Inputs start = new Inputs { KinstZip = inp.KinstZip, Kinst2Zip = inp.Kinst2Zip, KinstChd = inp.KinstChd, Kinst2Chd = inp.Kinst2Chd, Chdman = inp.Chdman };
            foreach (string g in GameFiles.Guesses()) GameFiles.FromFolder(g, start);
            Fill(start, false);
            CheckFiles();
        }

        void Fill(Inputs t, bool overwrite)
        {
            string[] v = { t.KinstZip, t.Kinst2Zip, t.KinstChd, t.Kinst2Chd, t.Chdman };
            for (int i = 0; i < 5; i++) if (v[i] != null && (overwrite || fileBoxes[i].Text.Length == 0)) fileBoxes[i].Text = v[i];
            CheckFiles();
        }

        Inputs Collect()
        {
            Func<int, string> f = i => { string s = fileBoxes[i].Text.Trim().Trim('"'); return s.Length == 0 ? null : s; };
            return new Inputs { Dir = inp.Dir, KinstZip = f(0), Kinst2Zip = f(1), KinstChd = f(2), Kinst2Chd = f(3), Chdman = f(4) };
        }

        bool DataHas(string rel) { return File.Exists(Path.Combine(inp.DataDir, rel)); }

        void CheckFiles()
        {
            Inputs t = Collect();
            // files already extracted by an earlier run do not need their source again
            bool romsDone = DataHas(@"roms\kinst\ki-l15d.u98") && DataHas(@"roms\kinst2\ki2-l14.u98");
            bool diskDone = DataHas(@"disk\kinst.raw") && DataHas(@"disk\kinst2.raw");
            string[] err = {
                romsDone && t.KinstZip == null ? null : GameFiles.CheckZip(t.KinstZip, GameFiles.KinstFiles, "Killer Instinct v1.5d"),
                romsDone && t.Kinst2Zip == null ? null : GameFiles.CheckZip(t.Kinst2Zip, GameFiles.Kinst2Files, "Killer Instinct 2 v1.4"),
                diskDone && t.KinstChd == null ? null : GameFiles.CheckChd(t.KinstChd),
                diskDone && t.Kinst2Chd == null ? null : GameFiles.CheckChd(t.Kinst2Chd),
                diskDone && t.Chdman == null ? null : GameFiles.CheckChdman(t.Chdman) };
            bool all = true;
            for (int i = 0; i < 5; i++)
            {
                bool already = (i < 2 ? romsDone : diskDone) && fileBoxes[i].Text.Trim().Length == 0;
                bool missing = fileBoxes[i].Text.Trim().Length == 0;
                fileErrors[i] = err[i];
                fileState[i].Text = err[i] == null ? (already ? "Already extracted" : "OK") : missing ? "Required" : "View error";
                fileState[i].Enabled = err[i] != null && !missing;
                fileState[i].AccessibleName = FileNames[i] + ": " + fileState[i].Text;
                all &= err[i] == null;
            }
            next.Enabled = all; next.Text = "Install";
        }

        void Next()
        {
            if (page == 1)
            {
                try { inp.Dir = Path.GetFullPath(dirBox.Text.Trim().Trim('"')); } catch { return; }
            }
            if (page == 2)
            {
                Inputs t = Collect();
                inp.KinstZip = t.KinstZip; inp.Kinst2Zip = t.Kinst2Zip; inp.KinstChd = t.KinstChd; inp.Kinst2Chd = t.Kinst2Chd; inp.Chdman = t.Chdman;
            }
            if (page == 1 && GameFiles.Bundled) { Show(3); return; }   // the arcade files come with this setup
            if (page == 3 && !installed) { StartInstall(); return; }
            if (page == 4) { FinishAndClose(); return; }
            Show(page + 1);
        }

        void PageInstall()
        {
            title.Text = "Installing"; subtitle.Text = "Setup is building the game data from your arcade files.";
            stepLabel = Text1("Starting...", 8, 40); stepLabel.Font = new Font(Font, FontStyle.Bold);
            bar = new ProgressBar { Maximum = 1000 }; bar.SetBounds(24, 50, 704, 24); body.Controls.Add(bar);
            timeLabel = Text1("", 78, 34); timeLabel.ForeColor = Color.DimGray;
            logBox = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, WordWrap = true, Font = new Font("Consolas", 8.5f), BackColor = Color.FromArgb(18, 18, 22), ForeColor = Color.Gainsboro };
            logBox.SetBounds(24, 116, 704, 238); body.Controls.Add(logBox);
            // the game files are copied first: Dad Fighter needs none of the data still being built
            dadButton = new Button { Text = "Play Dad Fighter while you wait", Enabled = false }; dadButton.SetBounds(24, 362, 260, 30); body.Controls.Add(dadButton);
            dadButton.Click += (s, e) => { try { System2.PlayDadFighter(inp); } catch (Exception x) { ShowError("Dad Fighter could not start", x.Message); } };
            classicButton = new Button { Text = "Play KI1 or KI2 Arcade", Enabled = false };
            classicButton.SetBounds(296, 362, 270, 30); body.Controls.Add(classicButton);
            classicButton.Click += (s, e) =>
            {
                try
                {
                    string exe = System2.Player(inp);
                    classicPlayer = Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = inp.GameDir, UseShellExecute = true });
                    classicButton.Enabled = false;
                }
                catch (Exception x) { ShowError("KI Ultimate could not start", x.Message); }
            };
            installErrorButton = new Button { Text = "View setup error", Visible = false };
            installErrorButton.SetBounds(598, 362, 130, 30);
            installErrorButton.Click += (s, e) => ShowInstallError();
            body.Controls.Add(installErrorButton);
            back.Enabled = false;
            StartInstall();
        }

        void StartInstall()
        {
            installing = true; installed = false; next.Enabled = false; next.Text = "Next >"; back.Enabled = false; engine.Error = null;
            installErrorButton.Hide();
            stepLabel.ForeColor = SystemColors.ControlText;
            started = DateTime.Now; progress = 0; status = "Starting";
            engine.Log = l => lines.Enqueue(l);
            engine.Status = s => { status = s; lines.Enqueue("== " + s); };
            engine.Progress = v => progress = v;
            if (timer == null) { timer = new System.Windows.Forms.Timer { Interval = 250 }; timer.Tick += (s, e) => Pump(); }
            timer.Start();
            string logFile = Path.Combine(inp.Dir, "install-log.txt");
            Thread th = new Thread(() =>
            {
                bool ok = engine.Run(inp);
                try { if (!IsDisposed) BeginInvoke((Action)(() => Done(ok))); } catch (InvalidOperationException) { }   // window already closed
            }) { IsBackground = true };
            th.Start();
        }

        void Pump()
        {
            StringBuilder b = new StringBuilder(); string l; int n = 0;
            while (n < 2000 && lines.TryDequeue(out l)) { b.Append(l).Append("\r\n"); n++; }
            if (b.Length > 0 && logBox != null && !logBox.IsDisposed)
            {
                try { File.AppendAllText(Path.Combine(inp.Dir, "install-log.txt"), b.ToString()); } catch { }
                if (logBox.TextLength > 400000) logBox.Text = logBox.Text.Substring(logBox.TextLength - 200000);
                logBox.AppendText(b.ToString());
            }
            if (bar != null && !bar.IsDisposed) bar.Value = Math.Max(0, Math.Min(1000, (int)(progress * 1000)));
            if (stepLabel != null && !stepLabel.IsDisposed) stepLabel.Text = status;
            if (dadButton != null && !dadButton.IsDisposed && !dadButton.Enabled && File.Exists(System2.DadLauncher(inp)) && (File.Exists(Path.Combine(inp.GameDir, "index.html")) || File.Exists(Path.Combine(inp.GameDir, "packages", "packages.json")))) dadButton.Enabled = true;
            if (classicButton != null && !classicButton.IsDisposed)
                classicButton.Enabled = File.Exists(inp.ClassicSetupMarker) && File.Exists(Path.Combine(inp.GameDir, "KI Ultimate.exe")) && (classicPlayer == null || classicPlayer.HasExited);
            if (timeLabel != null && !timeLabel.IsDisposed && installing) timeLabel.Text = "Elapsed " + (DateTime.Now - started).ToString(@"h\:mm\:ss") + "   ·   you can leave this running; closing it pauses the install";
        }

        void Done(bool ok)
        {
            installing = false; Pump(); timer.Stop();
            if (ok)
            {
                installed = true; stepLabel.Text = "Setup complete. Relaunch KI Ultimate to apply." ; stepLabel.ForeColor = Color.ForestGreen; bar.Value = 1000;
                timeLabel.Text = "Finished in " + (DateTime.Now - started).ToString(@"h\:mm\:ss") + ".";
                next.Enabled = true; next.Text = "Next >";
            }
            else
            {
                stepLabel.Text = "Setup could not finish."; stepLabel.ForeColor = Color.Firebrick;
                timeLabel.Text = "Open View setup error to read or copy the details.";
                installErrorButton.Show();
                ShowInstallError();
                next.Enabled = true; next.Text = "Try again"; back.Enabled = true;
            }
        }

        void ShowInstallError()
        {
            string logPath = Path.Combine(inp.Dir, "install-log.txt");
            ShowError("Setup could not finish", (engine.Error ?? "Unknown error.") + "\r\n\r\nInstall log: " + logPath);
        }

        void PageDone()
        {
            title.Text = "KI Ultimate is installed"; subtitle.Text = "Everything was extracted and checked.";
            Text1("KI Ultimate runs in your web browser (Chrome or Edge recommended) from a small local server that only this PC can reach. " +
                  "Start it with the shortcut; a console window stays open while you play (close it to stop).", 10, 50);
            desktopBox = new CheckBox { Text = "Create a desktop shortcut", Checked = true }; desktopBox.SetBounds(24, 70, 400, 26); body.Controls.Add(desktopBox);
            startBox = new CheckBox { Text = "Create a Start menu shortcut", Checked = true }; startBox.SetBounds(24, 98, 400, 26); body.Controls.Add(startBox);
            dadBox = new CheckBox { Text = "Also add Dad Fighter shortcuts (its own launcher)", Checked = true }; dadBox.SetBounds(24, 154, 500, 26); body.Controls.Add(dadBox);
            launchBox = new CheckBox { Text = "Play KI Ultimate now", Checked = classicPlayer == null || classicPlayer.HasExited }; launchBox.SetBounds(24, 126, 400, 26); body.Controls.Add(launchBox);
            Text1("Installed to", 190, 22).ForeColor = Color.DimGray;
            var installedPath = new TextBox { Text = inp.Dir, ReadOnly = true, Multiline = true, WordWrap = true, ScrollBars = ScrollBars.Vertical };
            installedPath.SetBounds(24, 215, 704, 65);
            body.Controls.Add(installedPath);
            next.Text = "Finish"; back.Enabled = false; cancel.Enabled = false;
        }

        void FinishAndClose()
        {
            try { System2.Finish(inp, desktopBox.Checked, startBox.Checked, dadBox.Checked); }
            catch (Exception e) { ShowError("The shortcuts could not be created", e.Message); }
            if (launchBox.Checked)
            {
                try { Process.Start(new ProcessStartInfo(System2.Player(inp)) { WorkingDirectory = inp.GameDir, UseShellExecute = true }); }
                catch (System.ComponentModel.Win32Exception e) { ShowError("KI Ultimate could not start", e.Message); return; }
            }
            Close();
        }
    }

    // ------------------------------------------------------------------------------------------------ entry point
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Dictionary<string, string> a = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (string s in args)
            {
                string t = s.TrimStart('/', '-'); int eq = t.IndexOf('=');
                if (eq < 0) a[t] = ""; else a[t.Substring(0, eq)] = t.Substring(eq + 1).Trim('"');
            }
            if (a.ContainsKey("uninstall")) { Application.EnableVisualStyles(); return System2.Uninstall(a.ContainsKey("silent")); }
            if (a.ContainsKey("silent")) return Silent(a);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Wizard());
            return 0;
        }

        static int Silent(Dictionary<string, string> a)
        {
            string v;
            Inputs inp = new Inputs { Dir = a.TryGetValue("dir", out v) ? Path.GetFullPath(v) : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "KI Ultimate") };
            inp.KinstZip = a.TryGetValue("kinstzip", out v) ? v : null; inp.Kinst2Zip = a.TryGetValue("kinst2zip", out v) ? v : null;
            inp.KinstChd = a.TryGetValue("kinstchd", out v) ? v : null; inp.Kinst2Chd = a.TryGetValue("kinst2chd", out v) ? v : null;
            inp.Chdman = a.TryGetValue("chdman", out v) ? v : null; inp.PrivateRuntime = a.ContainsKey("privateruntime");
            if (a.TryGetValue("mame", out v)) GameFiles.FromFolder(v, inp);
            foreach (string g in GameFiles.Guesses()) GameFiles.FromFolder(g, inp);
            Directory.CreateDirectory(inp.Dir);
            string logFile = Path.Combine(inp.Dir, "install-log.txt");
            object gate = new object();
            Engine e = new Engine();
            e.Log = l => { lock (gate) File.AppendAllText(logFile, l + "\r\n"); };
            e.Status = s => e.Log("== " + s);
            e.Log("MAME files: kinst.zip=" + (inp.KinstZip ?? "-") + " | kinst2.zip=" + (inp.Kinst2Zip ?? "-") + " | kinst.chd=" + (inp.KinstChd ?? "-") + " | kinst2.chd=" + (inp.Kinst2Chd ?? "-") + " | chdman=" + (inp.Chdman ?? "-"));
            bool ok = e.Run(inp);
            if (ok && !a.ContainsKey("noshortcuts")) { try { System2.Finish(inp, true, true); } catch (Exception x) { e.Log("shortcuts: " + x.Message); } }
            e.Log(ok ? "INSTALL OK" : "INSTALL FAILED: " + e.Error);
            return ok ? 0 : 1;
        }
    }
}
