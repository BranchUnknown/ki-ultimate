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

        // 1. the server: reuse one already running on this port (the game opened twice, or Play KI Ultimate.bat), else start it hidden
        Process server = null;
        if (!Answers(url))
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
        string flags = string.Join(" ", new[] {
            "--app=\"" + url + page + "\"",
            "--user-data-dir=\"" + profile + "\"",
            "--no-first-run", "--no-default-browser-check", "--disable-default-apps",
            "--start-maximized",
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
