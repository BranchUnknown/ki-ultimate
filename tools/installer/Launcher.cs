// KI Ultimate.exe: the game in its own window. Starts the local server (serve.ps1) hidden, opens the game in a Chromium
// browser already on every Windows 10/11 PC (Microsoft Edge; Google Chrome if Edge is missing) in app mode, with its own
// profile and the GPU / WebGL / autoplay switches the game wants, and stops the server when that window closes.
// Built by build-installer.ps1 with the C# compiler that ships with Windows (C# 5: no newer syntax) and put in the
// game folder by the installer. "Play KI Ultimate.bat" still works the old way (server window + default browser).
//
//   KI Ultimate.exe [--port N] [--page index.html?dadfighter]
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

static class KILauncher
{
    const string Title = "KI Ultimate";
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int processId);

    [STAThread]
    static int Main(string[] args)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        int port = 8643; string page = "index.html";
        for (int i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] == "--port") int.TryParse(args[i + 1], out port);
            if (args[i] == "--page") page = args[i + 1];
        }
        string serve = Path.Combine(root, "serve.ps1");
        if (!File.Exists(serve)) { Fail("serve.ps1 was not found next to KI Ultimate.exe. Repair the installation."); return 1; }
        string url = "http://localhost:" + port + "/";
        if (page == "index.html" && File.Exists(Path.Combine(root, "classic-setup.pending")))
            page = "index.html?classicSetup=1";

        // 1. the server: reuse one already running on this port only when it is THIS copy's (the game opened twice, or
        // Play KI Ultimate.bat), else start it hidden. Another copy left running (an older version, or a copy since moved
        // or reinstalled) would show its own files instead, so it is named and the player can close it; another program
        // holding the port is reported. serve.ps1 does the same for Play KI Ultimate.bat.
        Process server = null;
        string otherRoot; int otherPid;
        int found = Probe(url, root, out otherRoot, out otherPid);
        if (found == PortOther)
        {
            string where = string.IsNullOrEmpty(otherRoot) ? "an older copy" : otherRoot;
            var answer = MessageBox.Show("Another copy of KI Ultimate is already running on port " + port + ", from " + where + ".\n\n" +
                "This copy is in " + root + ". Opening the other one would play its files, not these.\n\n" +
                "Close the other copy and start this one?", Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (answer != DialogResult.Yes) return 0;
            if (!StopOther(url, port, otherPid)) { Fail("Port " + port + " is still in use. Close the other KI Ultimate window (or restart the PC), then start KI Ultimate again."); return 1; }
            found = PortFree;
        }
        else if (found == PortForeign)
        {
            Fail("KI Ultimate cannot start: port " + port + " is in use by another program.\n\nClose the program using it, or restart the PC, then start KI Ultimate again.");
            return 1;
        }
        if (found == PortFree)
        {
            var psi = new ProcessStartInfo("powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + serve + "\" -Port " + port + " -NoBrowser")
            { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
            try { server = Process.Start(psi); }
            catch (Exception e) { Fail("Could not start the game's server: " + e.Message); return 1; }
            // serve.ps1 compiles its server first (a few seconds; longer on a first start or a slow disk)
            DateTime until = DateTime.Now.AddSeconds(90);
            while (!Answers(url))
            {
                if (server.HasExited) { Fail("The game's server stopped while starting (port " + port + " may be in use by another program). Run \"Play KI Ultimate.bat\" to see why."); return 1; }
                if (DateTime.Now > until) { Stop(server); Fail("The game's server did not start in time. Run \"Play KI Ultimate.bat\" to see why."); return 1; }
                Thread.Sleep(300);
            }
        }

        // 2. the browser window
        string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KI Ultimate", "Browser");
        Directory.CreateDirectory(profile);
        string browser = FindBrowser();
        if (browser == null)
        {
            // no Chromium browser found: the default browser, as Play KI Ultimate.bat does (the server keeps running hidden
            // until this program is closed from Task Manager, so tell the player)
            Process.Start(url + page);
            if (server != null) { MessageBox.Show("Microsoft Edge or Google Chrome was not found, so the game opened in your default browser.\n\nClick OK when you are done playing to stop the game's server.", Title); Stop(server); }
            return 0;
        }
        var settings = LauncherSettings();
        string flags = string.Join(" ", new[] {
            "--app=\"" + url + page + "\"",
            "--user-data-dir=\"" + profile + "\"",
            "--no-first-run", "--no-default-browser-check", "--disable-default-apps",
            // Options > Display > Start in Fullscreen (launcher.json fullscreen: true) opens it full screen instead
            Fullscreen(settings) ? "--start-fullscreen" : "--start-maximized",
            // graphics: WebGL on the GPU even where the browser's blocklist would turn it off
            "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--enable-webgl",
            // sound and music start without a click first
            "--autoplay-policy=no-user-gesture-required",
            // full speed when the window is behind another (online matches keep their timing)
            "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
            "--disable-features=Translate,msEdgeTranslate,msUndersideButton,msHubApps,EdgeCollections,msShowWelcomePage",
            // a quiet browser: no welcome / what's-new pages, extension notices, sync prompts, crash-restore bubbles or
            // update traffic, and nothing left running in the background once the game window closes
            "--disable-extensions", "--disable-component-extensions-with-background-pages", "--disable-sync",
            "--disable-background-networking", "--disable-background-mode", "--no-pings",
            "--disable-session-crashed-bubble", "--hide-crash-restore-bubble",
        });
        // the graphics card and drawing API chosen in the game (Options > Graphics > Hardware Settings), saved by the
        // game's server in launcher.json: they are browser switches, so they take effect when the window next opens
        flags += GpuFlags(settings, url);
        // the profile is the game's alone: leftovers from an earlier session (Edge kept running in the background) are
        // closed, then the profile is marked as past Edge's first run before the browser reads it
        var leftovers = ProfilePids(profile);
        foreach (int pid in leftovers) try { Process.GetProcessById(pid).Kill(); } catch { }
        if (leftovers.Count > 0) Thread.Sleep(800);   // let them go before their files are touched
        Quiet(profile);
        // the browser opens its window after this process started it: pass on the right to come to the front
        AllowSetForegroundWindow(-1);
        try { Process.Start(new ProcessStartInfo(browser, flags) { UseShellExecute = false }); }
        catch (Exception e) { Stop(server); Fail("Could not open " + Path.GetFileName(browser) + ": " + e.Message); return 1; }

        // 3. wait until no browser process uses the game's profile any more (the window was closed), then stop the server.
        // The first process can hand off to one already running with this profile, so watch the profile, not that process.
        // The game counts as closed once no process on the game's profile shows a window (Edge can keep running hidden);
        // then that profile's leftover processes are closed, and the server if this launcher started it.
        DateTime opened = DateTime.Now; bool seen = false; int gone = 0;
        while (server == null || !server.HasExited)
        {
            Thread.Sleep(1000);
            var pids = ProfilePids(profile);
            bool visible = false;
            foreach (int pid in pids) try { if (Process.GetProcessById(pid).MainWindowHandle != IntPtr.Zero) { visible = true; break; } } catch { }
            if (visible) { seen = true; gone = 0; continue; }
            // not yet open (slow start): wait up to a minute for the first window
            if (!seen && (DateTime.Now - opened).TotalSeconds < 60 && pids.Count > 0) continue;
            if (++gone < 3) continue;   // a window can be missing for a moment (going full screen)
            foreach (int pid in pids) try { Process.GetProcessById(pid).Kill(); } catch { }
            break;
        }
        Stop(server);
        return 0;
    }

    const int PortFree = 0, PortOurs = 1, PortOther = 2, PortForeign = 3;

    // who answers on the game's port: nobody, this copy's server, another copy of KI Ultimate (its folder and server
    // process when it says), or some other program
    static int Probe(string url, string root, out string otherRoot, out int otherPid)
    {
        otherRoot = null; otherPid = 0;
        if (!Answers(url)) return PortFree;
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(url + "api/server/info"); r.Timeout = 3000; r.ReadWriteTimeout = 3000; r.Proxy = null;
            using (var res = r.GetResponse())
            using (var text = new StreamReader(res.GetResponseStream()))
            {
                var info = new JavaScriptSerializer().DeserializeObject(text.ReadToEnd()) as Dictionary<string, object>;
                object v;
                if (info == null || !info.TryGetValue("app", out v) || (v as string) != "ki-ultimate") return PortForeign;
                if (info.TryGetValue("root", out v)) otherRoot = v as string;
                if (info.TryGetValue("pid", out v) && v != null) try { otherPid = Convert.ToInt32(v); } catch { }
                return SameFolder(otherRoot, root) ? PortOurs : PortOther;
            }
        }
        catch (WebException e)
        {
            // an older KI Ultimate server has no /api/server/info (404) but does serve the game's page
            var res = e.Response as HttpWebResponse;
            if (res != null && res.StatusCode == HttpStatusCode.NotFound)
                try { using (var wc = new WebClient()) { wc.Proxy = null; if (wc.DownloadString(url).Contains("KI Ultimate")) return PortOther; } } catch { }
            return PortForeign;
        }
        catch { return PortForeign; }
    }

    static bool SameFolder(string a, string b)
    {
        if (string.IsNullOrEmpty(a) || string.IsNullOrEmpty(b)) return false;
        try { return string.Equals(RealPath(a).TrimEnd('\\'), RealPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase); }
        catch { return false; }
    }

    // the folder a path really is, through junctions and links (a moved game folder can leave a junction at its old
    // place, and a server started there is still this copy)
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetFinalPathNameByHandle(IntPtr handle, System.Text.StringBuilder path, uint size, uint flags);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static string RealPath(string dir)
    {
        string full = Path.GetFullPath(dir);
        IntPtr h = CreateFile(full, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero);   // any sharing, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS (folders)
        if (h == new IntPtr(-1)) return full;
        try
        {
            var path = new System.Text.StringBuilder(1024);
            uint n = GetFinalPathNameByHandle(h, path, 1024, 0);
            if (n == 0 || n >= 1024) return full;
            string real = path.ToString();
            if (real.StartsWith(@"\\?\UNC\")) return @"\\" + real.Substring(8);
            return real.StartsWith(@"\\?\") ? real.Substring(4) : real;
        }
        finally { CloseHandle(h); }
    }

    // closes the other copy's server: the process it named, else (older copies) the serve.ps1 windows started on this
    // port; true once the port is free
    static bool StopOther(string url, int port, int pid)
    {
        var ids = new List<int>();
        if (pid > 0) ids.Add(pid);
        else
            try
            {
                using (var q = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='powershell.exe' OR Name='pwsh.exe'"))
                    foreach (ManagementObject o in q.Get())
                    {
                        var cmd = o["CommandLine"] as string;
                        if (cmd == null || cmd.IndexOf("serve.ps1", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        var m = System.Text.RegularExpressions.Regex.Match(cmd, @"-Port\s+(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                        int p = m.Success ? int.Parse(m.Groups[1].Value) : 8643;   // serve.ps1's default port
                        if (p == port) ids.Add(Convert.ToInt32(o["ProcessId"]));
                    }
            }
            catch { }
        foreach (int id in ids) try { Process.GetProcessById(id).Kill(); } catch { }
        for (int i = 0; i < 20; i++) { if (!Answers(url)) return true; Thread.Sleep(500); }
        return false;
    }

    static bool Answers(string url)
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(url); r.Method = "HEAD"; r.Timeout = 1500; r.Proxy = null;
            using (r.GetResponse()) return true;
        }
        catch (WebException e) { return e.Response != null; }   // any HTTP answer means the server is up
        catch { return false; }
    }

    // %LOCALAPPDATA%\KI Ultimate\launcher.json, written by serve.ps1 (/api/launcher/settings) when the player changes them
    static Dictionary<string, object> LauncherSettings()
    {
        try
        {
            string file = Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KI Ultimate"), "launcher.json");
            if (File.Exists(file)) return new JavaScriptSerializer().DeserializeObject(File.ReadAllText(file)) as Dictionary<string, object>;
        }
        catch { }
        return null;
    }

    // gpu: high (the default, also when nothing is saved) = the high-performance card (usually the separate one, e.g.
    // NVIDIA or AMD), low = the power-saving one (usually the one built into the processor), auto = the browser's choice.
    // High by default: left to itself the browser can pick the processor's built-in graphics on a gaming laptop, and the
    // game then runs at a fraction of its speed (players with an RTX 4060 got the AMD Radeon built in beside it). angle: the API the browser draws
    // WebGL with (Direct3D 11 is its own default on Windows). Unknown values are ignored.
    // Start in Fullscreen (off unless the player turned it on)
    static bool Fullscreen(Dictionary<string, object> settings)
    {
        object v; return settings != null && settings.TryGetValue("fullscreen", out v) && v is bool && (bool)v;
    }

    // The chosen card's id for this Windows session ("high,low"), from the game's server, which lists the cards (serve.ps1
    // GpuCards). Null when no card is chosen, it is no longer in the PC, or the server is too old to say.
    static string CardLuid(string url)
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(url + "api/launcher/settings"); r.Timeout = 5000; r.ReadWriteTimeout = 5000; r.Proxy = null;
            using (var res = r.GetResponse())
            using (var text = new StreamReader(res.GetResponseStream()))
            {
                var answer = new JavaScriptSerializer().DeserializeObject(text.ReadToEnd()) as Dictionary<string, object>;
                object v; string luid = answer != null && answer.TryGetValue("gpuLuid", out v) ? v as string : null;
                return luid != null && System.Text.RegularExpressions.Regex.IsMatch(luid, @"^-?[0-9]{1,10},[0-9]{1,10}$") ? luid : null;
            }
        }
        catch { return null; }
    }

    static string GpuFlags(Dictionary<string, object> settings, string url)
    {
        object v; string flags = "";
        string gpu = settings != null && settings.TryGetValue("gpu", out v) ? v as string : null;
        string angle = settings != null && settings.TryGetValue("angle", out v) ? v as string : null;
        // Chromium's switch is force-high-performance-gpu, with hyphens (gpu/config/gpu_switches.cc). Until 2026-12-19 this
        // passed --force_high_performance_gpu, which Chromium may not match, so the choice could do nothing (Bug Forum #122:
        // an RTX 5070 Ti laptop at 40 FPS). Both spellings now; an unknown switch is ignored. Chromium has no low-power
        // switch, so "low" (saved by older builds) sends nothing, like auto: Windows decides.
        // card:...: one card picked by name. Only Direct3D takes the switch: Vulkan ignores it and OpenGL falls back to
        // software drawing, so those two (and a card no longer in the PC) get the high-performance card as usual.
        bool card = gpu != null && gpu.StartsWith("card:");
        string luid = card && angle != "vulkan" && angle != "gl" ? CardLuid(url) : null;
        if (luid != null) flags += " --use-adapter-luid=" + luid;
        else if (gpu == null || gpu == "high" || card) flags += " --force-high-performance-gpu --force_high_performance_gpu";
        if (angle == "d3d11" || angle == "d3d11on12" || angle == "vulkan" || angle == "gl") flags += " --use-angle=" + angle;
        return flags;
    }

    static string FindBrowser()
    {
        var places = new List<string>();
        foreach (var env in new[] { "ProgramFiles(x86)", "ProgramFiles", "LocalAppData" })
        {
            string b = Environment.GetEnvironmentVariable(env); if (string.IsNullOrEmpty(b)) continue;
            places.Add(Path.Combine(b, @"Microsoft\Edge\Application\msedge.exe"));
        }
        foreach (var exe in new[] { "msedge.exe", "chrome.exe" })
            foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
                try { using (var k = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe)) { var v = k == null ? null : k.GetValue(null) as string; if (!string.IsNullOrEmpty(v)) places.Add(v.Trim('"')); } } catch { }
        foreach (var env in new[] { "ProgramFiles", "ProgramFiles(x86)", "LocalAppData" })
        {
            string b = Environment.GetEnvironmentVariable(env); if (string.IsNullOrEmpty(b)) continue;
            places.Add(Path.Combine(b, @"Google\Chrome\Application\chrome.exe"));
        }
        foreach (var p in places) if (File.Exists(p)) return p;
        return null;
    }

    // processes of the browser running on the game's profile (it is passed to the browser and all its helper processes)
    static List<int> ProfilePids(string profile)
    {
        var list = new List<int>();
        try
        {
            using (var q = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='msedge.exe' OR Name='chrome.exe'"))
                foreach (ManagementObject o in q.Get())
                {
                    var cmd = o["CommandLine"] as string;
                    if (cmd != null && cmd.IndexOf(profile, StringComparison.OrdinalIgnoreCase) >= 0) list.Add(Convert.ToInt32(o["ProcessId"]));
                }
        }
        catch { }
        return list;
    }

    // Edge's new-user routine off for the game's profile: Chromium's first-run sentinel, Edge's first-run flags, background
    // mode off (Local State), and the welcome page marked as seen (Preferences). Best effort: a failure only means Edge
    // may show its welcome screens once.
    static void Quiet(string profile)
    {
        try { File.WriteAllText(Path.Combine(profile, "First Run"), ""); } catch { }
        Merge(Path.Combine(profile, "Local State"), new Dictionary<string, object> {
            { "fre", new Dictionary<string, object> { { "has_first_visible_browser_session_completed", true }, { "has_user_seen_fre", true }, { "oem_bookmarks_set", true } } },
            { "background_mode", new Dictionary<string, object> { { "enabled", false } } },
            // "Use graphics acceleration when available" stays on for the game's profile, whatever was set in it before
            { "hardware_acceleration_mode", new Dictionary<string, object> { { "enabled", true } } },
        });
        Directory.CreateDirectory(Path.Combine(profile, "Default"));
        Merge(Path.Combine(profile, "Default", "Preferences"), new Dictionary<string, object> {
            { "browser", new Dictionary<string, object> { { "has_seen_welcome_page", true }, { "show_home_button", false } } },
            { "session", new Dictionary<string, object> { { "restore_on_startup", 5 } } },
        });
    }

    static void Merge(string file, Dictionary<string, object> values)
    {
        try
        {
            var js = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
            var root = File.Exists(file) ? (js.DeserializeObject(File.ReadAllText(file)) as Dictionary<string, object>) : null;
            if (root == null) root = new Dictionary<string, object>();
            Into(root, values);
            File.WriteAllText(file, js.Serialize(root));
        }
        catch { }
    }

    static void Into(Dictionary<string, object> target, Dictionary<string, object> values)
    {
        foreach (var kv in values)
        {
            var sub = kv.Value as Dictionary<string, object>;
            object have; target.TryGetValue(kv.Key, out have);
            var haveSub = have as Dictionary<string, object>;
            if (sub != null && haveSub != null) Into(haveSub, sub);
            else target[kv.Key] = kv.Value;
        }
    }

    static void Stop(Process p)
    {
        if (p == null) return;
        try { if (!p.HasExited) p.Kill(); } catch { }
    }

    static void Fail(string message) { MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
}
