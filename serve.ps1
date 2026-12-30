# Local web server for KI Ultimate (no install needed): http://localhost:8643/ (a development copy: 8644, see -Port below)
#   /            this folder (the game)
#   /arcade/...  ../ki-arcade/out  (unpacked arcade programs, snapshots, extracted / upscaled art)
#   /disk/...    ../ki-arcade/disk (hard-disk images, read in byte ranges by the virtual IDE drive)
#   /api/server/restart  (POST, this page only) starts a fresh copy of this server in a new window and closes this one.
#   /api/ultracombo/{status,launch,path,browse}  Online Matches > Arcade Netplay: starts the player's own copy of UltraCombo
#                (thefixinhixon's native arcade port, MIT; not bundled) with --game / --host / --join. Only this page may call
#                it (Host + Origin + X-KI-Ultimate header checks); arguments are validated, the program path comes from
#                ultracombo-path.txt or a known folder, never from the request except through the path / browse endpoints (browse opens Windows' Open
#                window on this PC), which only accept an existing file named UltraCombo.exe.
# Windows' built-in HTTP server (HttpListener) driven by a small C# class compiled at start-up, so requests are
# served in parallel and fast (the art is thousands of small files).
param([int]$Port = 8643, [switch]$NoBrowser, [string]$Page = "index.html")   # Page: what the browser opens (Play Dad Fighter.bat: index.html?dadfighter)
# A development copy (a git checkout without version.json) has its own port, so its browser cache and saved settings stay
# apart from an installed game's. -Port 8643 puts it on the game's usual port (the browser tests expect that).
function Get-KIDefaultPort([string]$Folder) {
    if ((Test-Path -LiteralPath (Join-Path $Folder '.git')) -and -not (Test-Path -LiteralPath (Join-Path $Folder 'version.json'))) { 8644 } else { 8643 }
}
if (-not $PSBoundParameters.ContainsKey('Port')) { $Port = Get-KIDefaultPort (Split-Path -Parent $MyInvocation.MyCommand.Path) }
# The server class needs Windows PowerShell 5.1 (.NET Framework: HttpListener WebSockets, System.Web.Extensions).
# Started from PowerShell 7 (pwsh), run this same script in Windows PowerShell instead, in this window.
if ($PSVersionTable.PSEdition -eq 'Core') {
    $winPS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $relay = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $MyInvocation.MyCommand.Path, '-Port', $Port, '-Page', $Page)
    if ($NoBrowser) { $relay += '-NoBrowser' }
    & $winPS @relay
    return
}
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Out = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, '..\ki-arcade\out'))
$Disk = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, '..\ki-arcade\disk'))

$serverSource = @'
using System; using System.IO; using System.Net; using System.Threading; using System.Collections.Generic; using System.Net.WebSockets; using System.Threading.Tasks;
public static class KIServe {
  static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
    {".html","text/html; charset=utf-8"}, {".js","text/javascript; charset=utf-8"}, {".css","text/css"}, {".png","image/png"},
    {".webp","image/webp"}, {".json","application/json"}, {".md","text/plain; charset=utf-8"}, {".txt","text/plain; charset=utf-8"},
    {".bin","application/octet-stream"}, {".gz","application/octet-stream"}, {".wav","audio/wav"}, {".raw","application/octet-stream"},
    {".gif","image/gif"}, {".jpg","image/jpeg"}, {".jpeg","image/jpeg"}, {".svg","image/svg+xml"}, {".ico","image/x-icon"},
    {".glb","model/gltf-binary"}, {".mp4","video/mp4"}, {".webm","video/webm"}, {".mp3","audio/mpeg"}, {".ogg","audio/ogg"}, {".flac","audio/flac"}, {".m4a","audio/mp4"}, {".obj","text/plain"}, {".mtl","text/plain"},
    {".woff2","font/woff2"}, {".ttf","font/ttf"} };
  // compressible text types; the gzip of a file is kept per (path, mtime) so the large tables are compressed once
  static readonly HashSet<string> TextTypes = new HashSet<string> { ".html", ".js", ".css", ".json", ".md", ".txt", ".obj", ".mtl", ".svg" };
  static readonly Dictionary<string, byte[]> Gz = new Dictionary<string, byte[]>(); static long gzBytes;
  // only the game's own files are served from the project root (KIPakLib.Vfs.Served); notes, docs, tools, tests and
  // scripts next to it are not
  static string root, outDir, diskDir; static int port; static KIPakLib.Vfs vfs;
  public static void Run(string r, string o, string d, int p) {
    root = Path.GetFullPath(r); outDir = Path.GetFullPath(o); diskDir = Path.GetFullPath(d); port = p;
    vfs = new KIPakLib.Vfs(root, outDir);
    foreach (string w in vfs.Warnings) Console.WriteLine("Packages: " + w);
    if (vfs.Mode != "dev") Console.WriteLine("Game files: " + vfs.Layers.Count + " layers (" + vfs.Mode + " mode)");
    var l = new HttpListener(); l.Prefixes.Add("http://localhost:" + port + "/"); l.Start();
    ThreadPool.SetMinThreads(16, 16);
    while (true) { var c = l.GetContext(); ThreadPool.QueueUserWorkItem(_ => Handle(c)); }
  }
  static void Handle(HttpListenerContext c) {
    try {
      string p = Uri.UnescapeDataString(c.Request.Url.AbsolutePath);
      // this page only (Host header: DNS rebinding), static files included
      if (!Ours(c, false)) { c.Response.StatusCode = 403; c.Response.Close(); return; }
      if (p.StartsWith("/api/ultracombo/")) { UltraCombo(c, p.Substring(16)); return; }
      if (p == "/api/custom-packs") { CustomPacks(c); return; }
      if (p == "/api/custom-fighter/importer") { LaunchImporter(c); return; }
      if (p == "/api/custom-fighter/bake") { BakeWorkshop(c); return; }
      if (p.StartsWith("/api/custom-sounds/")) { CustomSounds(c, p.Substring(19)); return; }
      if (p == "/api/netplay") { RelayNetplay(c); return; }
      if (p == "/api/server/restart") { Restart(c); return; }
      // which copy this server runs from: a second launch asks before reusing the port (see the start-up check below)
      if (p == "/api/setup/status") {
        c.Response.Headers["Cache-Control"] = "no-store";
        bool pending = File.Exists(Path.Combine(root, "classic-setup.pending"));
        bool complete = File.Exists(Path.Combine(root, "classic-setup.complete"));
        Json(c, 200, "{\"state\":\"" + (pending ? "classic" : complete ? "complete" : "unknown") + "\"}");
        return;
      }
      if (p == "/api/server/info") { Json(c, 200, new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new Dictionary<string, object> { {"app", "ki-ultimate"}, {"root", root}, {"pid", System.Diagnostics.Process.GetCurrentProcess().Id} })); return; }
      // the graphics card / drawing API KI Ultimate.exe opens the game window with (Options > Graphics > Hardware Settings)
      if (p == "/api/launcher/settings") { LauncherSettings(c); return; }
      if (p.StartsWith("/api/vfs/")) { VfsApi(c, p.Substring(9)); return; }
      if (p.StartsWith("/api/update/")) { UpdateApi(c, p.Substring(12)); return; }
      // /disk/: the hard-disk images (read in byte ranges by the virtual IDE drive), always loose, never packaged
      if (p.StartsWith("/disk/")) {
        string dir = diskDir.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        string f = Path.GetFullPath(Path.Combine(dir, p.Substring(6)));
        if (!f.StartsWith(dir, StringComparison.OrdinalIgnoreCase) || !File.Exists(f)) { c.Response.StatusCode = 404; c.Response.Close(); return; }
        ServeFile(c, f, true, Path.GetExtension(f).ToLowerInvariant()); return;
      }
      // everything else through the virtual filesystem (tools/kipak/KIPak.cs, docs/packaging/VFS.md): mods, patches,
      // packages, loose files; only the game's own folders are reachable (KIPakLib.Vfs.Served)
      string vp = p == "/" ? "index.html" : KIPakLib.Vfs.Normalize(p);
      if (vp == null || !KIPakLib.Vfs.IsServed(vp)) { c.Response.StatusCode = 404; c.Response.Close(); return; }
      vfs.Refresh(false);
      KIPakLib.Hit hit = vfs.Resolve(vp);
      if (hit == null) { c.Response.StatusCode = 404; c.Response.Close(); return; }
      c.Response.Headers["X-KI-Source"] = hit.LayerId;
      bool cache = vp.StartsWith(KIPakLib.Vfs.Arcade, StringComparison.OrdinalIgnoreCase);
      string ext = Path.GetExtension(vp).ToLowerInvariant();
      if (ext == ".kipack" && vp.StartsWith("arcade/art/", StringComparison.OrdinalIgnoreCase) && HasLooseTextureOverrides(vp, hit))
        c.Response.Headers["X-KI-Loose-Textures"] = "1";
      if (hit.File != null) ServeFile(c, hit.File, cache, ext); else ServeEntry(c, hit, cache, ext);
    } catch (Exception) { try { c.Response.Abort(); } catch (Exception) { } }
  }
  static bool HasLooseTextureOverrides(string vp, KIPakLib.Hit pack) {
    string path = Path.Combine(outDir, vp.Substring(KIPakLib.Vfs.Arcade.Length));
    string directory = Path.GetDirectoryName(path);
    if (!Directory.Exists(directory)) return false;
    try {
      DateTime packedAt = pack.File == null ? pack.Pkg.Modified : File.GetLastWriteTimeUtc(pack.File);
      Dictionary<string, object> index = null;
      if (pack.File != null) using (var reader = new BinaryReader(new FileStream(pack.File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))) {
        if (reader.ReadUInt32() == 0x5054494B) {
          int size = reader.ReadInt32();
          if (size > 0 && size <= 16 * 1048576 && size <= reader.BaseStream.Length - 8) {
            var parser = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 16 * 1048576 };
            index = parser.Deserialize<Dictionary<string, object>>(System.Text.Encoding.UTF8.GetString(reader.ReadBytes(size)));
          }
        }
      }
      foreach (string file in Directory.EnumerateFiles(directory)) {
        string ext = Path.GetExtension(file).ToLowerInvariant();if (ext != ".png" && ext != ".webp") continue;
        var info = new FileInfo(file);
        if (info.LastWriteTimeUtc > packedAt) return true;
        object entry;
        if (index != null && index.TryGetValue(info.Name, out entry)) {
          var record = entry as System.Collections.IList;
          if (record != null && record.Count > 1 && info.Length != Convert.ToInt64(record[1])) return true;
        }
      }
    } catch (IOException) { }
    catch (ArgumentException) { }
    catch (InvalidOperationException) { }
    return false;
  }
  // headers and 304 shared by loose files and package entries; true when the 304 was sent
  static bool Validators(HttpListenerContext c, DateTime mtime, string source, bool cache, string ext) {
    c.Response.ContentType = Types.ContainsKey(ext) ? Types[ext] : "application/octet-stream";
    c.Response.Headers["Cache-Control"] = cache ? "max-age=3600" : "no-cache";
    c.Response.Headers["Accept-Ranges"] = "bytes";
    // The browser revalidates (no-cache) and gets 304 only for the very same file: the tag names the file it came from,
    // its date and its size. Dates alone are not enough: every copy of the game shares http://localhost:8643, so an older
    // release would be told to keep the newer scripts of another copy (and online matches then refuse the "version").
    // If-Modified-Since is ignored on purpose, so scripts cached before this tag existed are fetched again.
    mtime = mtime.AddTicks(-(mtime.Ticks % TimeSpan.TicksPerSecond));
    c.Response.Headers["Last-Modified"] = mtime.ToString("R");
    string tag = Tag(source); c.Response.Headers["ETag"] = tag;
    string known = c.Request.Headers["If-None-Match"];
    if (known != null && c.Request.Headers["Range"] == null && known.Contains(tag)) {
      c.Response.StatusCode = 304; c.Response.Close(); return true;
    }
    return false;
  }
  static string Tag(string source) {
    using (var sha = System.Security.Cryptography.SHA256.Create())
      return "\"" + BitConverter.ToString(sha.ComputeHash(System.Text.Encoding.UTF8.GetBytes(source)), 0, 12).Replace("-", "").ToLowerInvariant() + "\"";
  }
  static readonly HashSet<string> Verified = new HashSet<string>(StringComparer.Ordinal);
  static bool WantsGzip(HttpListenerContext c) { return c.Request.Headers["Range"] == null && (c.Request.Headers["Accept-Encoding"] ?? "").Contains("gzip"); }
  static void ServeFile(HttpListenerContext c, string f, bool cache, string ext) {
    DateTime mtime = File.GetLastWriteTimeUtc(f);
    if (Validators(c, mtime, f + "|" + mtime.Ticks + "|" + new FileInfo(f).Length, cache, ext)) return;
    // gzip for text (scripts, tables, stylesheets) when the browser accepts it and asked for the whole file
    if (TextTypes.Contains(ext) && WantsGzip(c)) { SendBytes(c, Gzip(f, mtime.AddTicks(-(mtime.Ticks % TimeSpan.TicksPerSecond)), () => File.ReadAllBytes(f)), true); return; }
    using (var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 65536)) SendRange(c, fs, 0, fs.Length);
  }
  // a package entry: stored entries stream (ranges seek inside the package), deflated ones go out as gzip untouched
  static void ServeEntry(HttpListenerContext c, KIPakLib.Hit hit, bool cache, string ext) {
    var e = hit.Entry; var pkg = hit.Pkg;
    if (Validators(c, pkg.Modified, pkg.File + "|" + pkg.Modified.Ticks + "|" + e.Path + "|" + e.Crc + "|" + e.Size, cache, ext)) return;
    if (e.Method == 1 && WantsGzip(c)) {
      c.Response.Headers["Content-Encoding"] = "gzip"; c.Response.Headers["Vary"] = "Accept-Encoding";
      c.Response.ContentLength64 = e.Stored + 18;
      if (c.Request.HttpMethod != "HEAD") {
        var o = c.Response.OutputStream;
        o.Write(new byte[] { 0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 255 }, 0, 10);
        using (var fs = pkg.Open()) Copy(fs, e.Offset, e.Stored, o);
        var t = new byte[8]; BitConverter.GetBytes(e.Crc).CopyTo(t, 0); BitConverter.GetBytes((uint)(e.Size & 0xffffffff)).CopyTo(t, 4); o.Write(t, 0, 8);
      }
      c.Response.Close(); return;
    }
    // a stored entry is checked against its CRC-32 before it is first sent whole; after that it streams (larger
    // entries and byte ranges always stream: `kipak verify` and the updater's repair check those)
    if (e.Method == 0 && c.Request.Headers["Range"] == null && e.Size <= 16 * 1048576) {
      string key = pkg.File + "|" + pkg.Modified.Ticks + "|" + e.Path; bool known; lock (Verified) known = Verified.Contains(key);
      if (!known) {
        byte[] body; try { body = pkg.Read(e); } catch (Exception) { c.Response.StatusCode = 500; c.Response.Close(); return; }
        lock (Verified) { if (Verified.Count > 100000) Verified.Clear(); Verified.Add(key); }
        SendBytes(c, body, false); return;
      }
    }
    if (e.Method == 0) { using (var fs = pkg.Open()) SendRange(c, fs, e.Offset, e.Size); return; }
    if (TextTypes.Contains(ext) && WantsGzip(c)) { SendBytes(c, Gzip(pkg.File + "|" + e.Path, pkg.Modified, () => pkg.Read(e)), true); return; }
    using (var ms = new MemoryStream(pkg.Read(e), false)) SendRange(c, ms, 0, e.Size);
  }
  static void SendBytes(HttpListenerContext c, byte[] body, bool gzip) {
    if (gzip) { c.Response.Headers["Content-Encoding"] = "gzip"; c.Response.Headers["Vary"] = "Accept-Encoding"; }
    c.Response.ContentLength64 = body.Length;
    if (c.Request.HttpMethod != "HEAD") c.Response.OutputStream.Write(body, 0, body.Length);
    c.Response.Close();
  }
  static void Copy(Stream from, long offset, long n, Stream to) {
    from.Seek(offset, SeekOrigin.Begin); var buf = new byte[65536];
    while (n > 0) { int k = from.Read(buf, 0, (int)Math.Min(buf.Length, n)); if (k <= 0) break; to.Write(buf, 0, k); n -= k; }
  }
  // the whole of [baseOffset, baseOffset + size) or the requested byte range of it
  static void SendRange(HttpListenerContext c, Stream s, long baseOffset, long size) {
    long a = 0, z = size - 1;
    string range = c.Request.Headers["Range"];
    if (range != null && range.StartsWith("bytes=")) {
      string[] ab = range.Substring(6).Split('-');
      if (ab[0] == "") { a = Math.Max(0, size - long.Parse(ab[1])); z = size - 1; }
      else { a = long.Parse(ab[0]); z = ab.Length > 1 && ab[1] != "" ? Math.Min(long.Parse(ab[1]), size - 1) : size - 1; }
      if (a > z || a >= size) { c.Response.StatusCode = 416; c.Response.Headers["Content-Range"] = "bytes */" + size; c.Response.Close(); return; }
      c.Response.StatusCode = 206; c.Response.Headers["Content-Range"] = "bytes " + a + "-" + z + "/" + size;
    }
    long n = Math.Max(0, z - a + 1); c.Response.ContentLength64 = n;
    if (c.Request.HttpMethod != "HEAD" && n > 0) Copy(s, baseOffset + a, n, c.Response.OutputStream);
    c.Response.Close();
  }
  // Diagnostics: GET /api/vfs/status, /api/vfs/which?path=js/main.js, /api/vfs/list?prefix=Stages/
  static void VfsApi(HttpListenerContext c, string op) {
    if (c.Request.HttpMethod != "GET") { Json(c, 405, "{}"); return; }
    var ser = new System.Web.Script.Serialization.JavaScriptSerializer(); ser.MaxJsonLength = 64 * 1024 * 1024;
    try {
      vfs.Refresh(true);
      if (op == "status") {
        var layers = new List<object>();
        foreach (var l in vfs.Layers) layers.Add(new Dictionary<string, object> { {"id", l.Id}, {"kind", l.Kind}, {"role", l.Role}, {"entries", l.Pkg != null ? (object)l.Pkg.Entries.Count : null}, {"version", l.Version}, {"refusedScripts", new List<string>(l.Refused)} });
        Json(c, 200, ser.Serialize(new Dictionary<string, object> { {"mode", vfs.Mode}, {"layers", layers}, {"warnings", vfs.Warnings}, {"server", "serve.ps1"} })); return;
      }
      if (op == "which") {
        string vp = KIPakLib.Vfs.Normalize(c.Request.QueryString["path"] ?? "");
        if (vp == null || !KIPakLib.Vfs.IsServed(vp)) { Json(c, 200, ser.Serialize(new Dictionary<string, object> { {"path", vp}, {"allowed", false}, {"source", null} })); return; }
        KIPakLib.Hit w; string deletedBy; var all = vfs.Candidates(vp, out w, out deletedBy); var list = new List<object>(); bool past = false;
        foreach (var h in all) { list.Add(new Dictionary<string, object> { {"layer", h.LayerId}, {"role", h.Role}, {"deleted", h.Deleted}, {"size", h.Size}, {"shadowed", past} }); past = true; }
        Json(c, 200, ser.Serialize(new Dictionary<string, object> { {"path", vp}, {"allowed", true}, {"source", w != null ? w.LayerId : null}, {"deletedBy", deletedBy}, {"candidates", list} })); return;
      }
      if (op == "list") {
        var paths = vfs.List(c.Request.QueryString["prefix"] ?? ""); int n = paths.Count;
        if (n > 5000) paths = paths.GetRange(0, 5000);
        Json(c, 200, ser.Serialize(new Dictionary<string, object> { {"count", n}, {"paths", paths}, {"truncated", n > 5000} })); return;
      }
      Json(c, 404, "{\"error\":\"unknown\"}");
    } catch (Exception e) { Json(c, 500, ser.Serialize(new Dictionary<string, object> { {"error", e.Message} })); }
  }
  // Updates: tools/updater/updater.js does all the work in its own process; this only starts it and reports its
  // .update/status.json. GET status; POST check|download (the game keeps running); POST apply|repair|rollback (the
  // updater waits for this server to exit, changes the files, then starts it again). ?channel=stable|beta
  static readonly object updLock = new object(); static System.Diagnostics.Process updProc; static string updCmd;
  static string FindNode() {
    string own = Path.GetFullPath(Path.Combine(root, "..", "runtime", "node", "node.exe"));
    if (File.Exists(own)) return own;
    foreach (string d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)) {
      string t = d.Trim().Trim('"'); if (t.Length == 0) continue;
      try { string f = Path.Combine(t, "node.exe"); if (File.Exists(f)) return f; } catch (Exception) { }
    }
    return null;
  }
  static string JsonFile(string f) {
    try { if (!File.Exists(f)) return "null"; string t = File.ReadAllText(f); new System.Web.Script.Serialization.JavaScriptSerializer().DeserializeObject(t); return t; }
    catch (Exception) { return "null"; }
  }
  static void UpdateApi(HttpListenerContext c, string op) {
    bool post = c.Request.HttpMethod == "POST";
    if (!Ours(c, post)) { Json(c, 403, "{\"ok\":false,\"error\":\"refused\"}"); return; }
    string script = Path.Combine(root, "tools", "updater", "updater.js"), node = FindNode(), state = Path.Combine(root, ".update");
    string running;
    lock (updLock) { if (updProc != null && updProc.HasExited) { updProc = null; updCmd = null; } running = updCmd; }
    if (op == "status" && !post) {
      bool dev = Directory.Exists(Path.Combine(root, ".git")) && !File.Exists(Path.Combine(root, "version.json"));
      Json(c, 200, "{\"ok\":true,\"server\":\"serve.ps1\",\"mode\":" + Js(vfs.Mode) + ",\"available\":" + (node != null && File.Exists(script) ? "true" : "false") +
        ",\"managed\":" + (File.Exists(Path.Combine(root, "packages", "installed-manifest.json")) ? "true" : "false") + ",\"devCheckout\":" + (dev ? "true" : "false") +
        ",\"running\":" + Js(running) + ",\"version\":" + JsonFile(Path.Combine(root, "version.json")) + ",\"status\":" + JsonFile(Path.Combine(state, "status.json")) +
        ",\"interrupted\":" + (File.Exists(Path.Combine(state, "journal.json")) ? "true" : "false") + ",\"canRollback\":" + (File.Exists(Path.Combine(state, "last-transaction.json")) ? "true" : "false") + "}");
      return;
    }
    var known = new HashSet<string> { "check", "download", "apply", "repair", "rollback" };
    if (!post || !known.Contains(op)) { Json(c, 404, "{\"ok\":false,\"error\":\"unknown\"}"); return; }
    if (node == null || !File.Exists(script)) { Json(c, 503, "{\"ok\":false,\"error\":\"The updater needs Node.js, which was not found.\"}"); return; }
    string channel = c.Request.QueryString["channel"];
    if (channel != null && channel != "stable" && channel != "beta") { Json(c, 400, "{\"ok\":false,\"error\":\"channel\"}"); return; }
    bool restarts = op == "apply" || op == "repair" || op == "rollback";
    // each run gets an id the updater writes into status.json: the game only takes a result carrying its own id
    string opId = Guid.NewGuid().ToString("N").Substring(0, 16);
    string args = "\"" + script + "\" " + op + " --json --op-id " + opId + (channel != null ? " --channel " + channel : "");
    if (restarts) args += " --wait-pid " + System.Diagnostics.Process.GetCurrentProcess().Id + " --restart " + port;
    lock (updLock) {
      if (updCmd != null) { Json(c, 409, "{\"ok\":false,\"error\":\"busy\",\"running\":" + Js(updCmd) + "}"); return; }
      var si = new System.Diagnostics.ProcessStartInfo(node, args);
      si.UseShellExecute = false; si.CreateNoWindow = true; si.WorkingDirectory = root;
      try { updProc = System.Diagnostics.Process.Start(si); updCmd = op; }
      catch (Exception e) { Json(c, 500, "{\"ok\":false,\"error\":" + Js(e.Message) + "}"); return; }
    }
    Json(c, 202, "{\"ok\":true,\"started\":" + Js(op) + ",\"opId\":" + Js(opId) + ",\"restarting\":" + (restarts ? "true" : "false") + "}");
    // the updater replaces files this server holds open (packages), so it waits for this process to end
    if (restarts) new Thread(() => { Thread.Sleep(500); System.Diagnostics.Process.GetCurrentProcess().Kill(); }).Start();
  }
  static byte[] Gzip(string f, DateTime mtime, Func<byte[]> load) {
    string key = f + "|" + mtime.Ticks;
    lock (Gz) { byte[] hit; if (Gz.TryGetValue(key, out hit)) return hit; }
    byte[] raw = load();
    using (var ms = new MemoryStream()) {
      using (var z = new System.IO.Compression.GZipStream(ms, System.IO.Compression.CompressionMode.Compress, true)) z.Write(raw, 0, raw.Length);
      byte[] body = ms.ToArray();
      lock (Gz) { if (gzBytes > 256L * 1024 * 1024) { Gz.Clear(); gzBytes = 0; } if (!Gz.ContainsKey(key)) { Gz[key] = body; gzBytes += body.Length; } }
      return body;
    }
  }
  // ---- UltraCombo hand-off (Online Matches > Arcade Netplay)
  const string UC_EXE = "UltraCombo.exe";
  static string UcConfig { get { return Path.Combine(root, "ultracombo-path.txt"); } }
  static string UcExe(string p) {
    if (string.IsNullOrEmpty(p)) return null;
    try { p = Path.GetFullPath(p.Trim().Trim('"')); } catch (Exception) { return null; }
    if (Directory.Exists(p)) p = Path.Combine(p, UC_EXE);
    return File.Exists(p) && string.Equals(Path.GetFileName(p), UC_EXE, StringComparison.OrdinalIgnoreCase) ? p : null;
  }
  static string FindUltraCombo() {
    try { if (File.Exists(UcConfig)) { string e = UcExe(File.ReadAllText(UcConfig)); if (e != null) return e; } } catch (Exception) { }
    string parent = Path.GetDirectoryName(root), dl = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
    foreach (string b in new[] { parent, dl }) foreach (string n in new[] { "UltraCombo", "UltraCombo-Windows", "UltraCombo-main" }) {
      string e = UcExe(Path.Combine(b, n)); if (e != null) return e;
      e = UcExe(Path.Combine(Path.Combine(Path.Combine(b, n), "dist"), "windows")); if (e != null) return e;
      e = UcExe(Path.Combine(Path.Combine(b, n), "UltraCombo-Windows")); if (e != null) return e;
    }
    return null;
  }
  static string Js(string v) { return v == null ? "null" : "\"" + v.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }
  // %LOCALAPPDATA%\KI Ultimate\launcher.json, read by KI Ultimate.exe (Launcher.cs) when it opens the browser: gpu high
  // (the default when unset) / low / auto (the browser's choice) / card:... (one card, an id from GpuCards) and angle auto / d3d11 / d3d11on12 / vulkan / gl. GET reads them; POST {gpu?, angle?, fullscreen?} changes them.
  // "launcher" in the answer says whether this copy has KI Ultimate.exe (the only way they take effect), "cardPick" whether
  // that exe is new enough to open the game on a chosen card, "gpuCards" lists this PC's cards ({id, name}) and "gpuLuid"
  // is the chosen card's Windows id for this session (it changes between restarts, so it is looked up on every request).
  static readonly string[] GpuChoices = { "auto", "high", "low" }, AngleChoices = { "auto", "d3d11", "d3d11on12", "vulkan", "gl" };
  static void LauncherSettings(HttpListenerContext c) {
    bool post = c.Request.HttpMethod == "POST";
    if (!Ours(c, post)) { Json(c, 403, "{\"ok\":false}"); return; }
    var js = new System.Web.Script.Serialization.JavaScriptSerializer();
    string file = Path.Combine(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KI Ultimate"), "launcher.json");
    Dictionary<string, object> saved = null;
    try { if (File.Exists(file)) saved = js.DeserializeObject(File.ReadAllText(file)) as Dictionary<string, object>; } catch { }
    if (saved == null) saved = new Dictionary<string, object>();
    if (post) {
      Dictionary<string, object> change = null;
      try { string body; using (var r = new StreamReader(c.Request.InputStream, System.Text.Encoding.UTF8)) body = r.ReadToEnd(); change = js.DeserializeObject(body) as Dictionary<string, object>; } catch { }
      if (change == null) { Json(c, 400, "{\"ok\":false}"); return; }
      object v;
      if (change.TryGetValue("gpu", out v) && (Array.IndexOf(GpuChoices, v as string) >= 0 || GpuCards().Exists(delegate(GpuCard g) { return g.Id == v as string; }))) saved["gpu"] = v;
      if (change.TryGetValue("angle", out v) && Array.IndexOf(AngleChoices, v as string) >= 0) saved["angle"] = v;
      if (change.TryGetValue("fullscreen", out v) && v is bool) saved["fullscreen"] = v;   // Options > Display > Start in Fullscreen
      try { Directory.CreateDirectory(Path.GetDirectoryName(file)); File.WriteAllText(file, js.Serialize(saved)); }
      catch (Exception e) { Json(c, 500, js.Serialize(new Dictionary<string, object> { {"ok", false}, {"error", e.Message} })); return; }
    }
    var answer = new Dictionary<string, object>(saved);
    string exe = Path.Combine(root, "KI Ultimate.exe");
    answer["ok"] = true; answer["launcher"] = File.Exists(exe); answer["cardPick"] = PicksCards(exe);
    var cards = new List<object>(); object chosen; saved.TryGetValue("gpu", out chosen); answer.Remove("gpuLuid");
    foreach (GpuCard g in GpuCards()) {
      cards.Add(new Dictionary<string, object> { {"id", g.Id}, {"name", g.Name} });
      if (g.Id == chosen as string) answer["gpuLuid"] = g.Luid;
    }
    answer["gpuCards"] = cards;
    Json(c, 200, js.Serialize(answer));
  }
  // an exe from before the card list existed lacks the browser switch in its text (KI Ultimate.exe only comes with the installer)
  static bool PicksCards(string exe) {
    try { return File.Exists(exe) && System.Text.Encoding.Unicode.GetString(File.ReadAllBytes(exe)).Contains("use-adapter-luid")
      || File.Exists(exe) && System.Text.Encoding.Unicode.GetString(File.ReadAllBytes(exe), 1, (int)new FileInfo(exe).Length - 1).Contains("use-adapter-luid"); }
    catch { return false; }
  }
  // This PC's graphics cards, from DXGI (what the browser itself draws through). Id: maker, model, board and, for two of
  // the same card, which one; it stays the same between restarts. Luid: "high,low", the form --use-adapter-luid takes.
  class GpuCard { public string Id, Name, Luid; }
  static List<GpuCard> GpuCards() {
    var list = new List<GpuCard>(); object made = null;
    try {
      Guid iid = typeof(IDXGIFactory1).GUID;
      if (CreateDXGIFactory1(ref iid, out made) < 0) return list;
      var factory = (IDXGIFactory1)made; IDXGIAdapter1 adapter;
      for (uint i = 0; i < 16 && factory.EnumAdapters1(i, out adapter) >= 0; i++) {
        AdapterDesc d; int got = adapter.GetDesc1(out d); System.Runtime.InteropServices.Marshal.ReleaseComObject(adapter);
        // not cards: the software renderer (flag 2; also Microsoft's Basic Render Driver by its ids)
        if (got < 0 || (d.Flags & 2) != 0 || (d.VendorId == 0x1414 && d.DeviceId == 0x8c)) continue;
        string luid = d.LuidHigh + "," + d.LuidLow;
        if (list.Exists(delegate(GpuCard g) { return g.Luid == luid; })) continue;
        string id = string.Format("card:{0:x4}:{1:x4}:{2:x8}", d.VendorId, d.DeviceId, d.SubSysId), name = d.Description.Trim();
        int same = list.FindAll(delegate(GpuCard g) { return g.Id == id || g.Id.StartsWith(id + "#"); }).Count;
        int named = list.FindAll(delegate(GpuCard g) { return g.Name == name || g.Name.StartsWith(name + " (#"); }).Count;
        list.Add(new GpuCard { Id = same == 0 ? id : id + "#" + (same + 1), Name = named == 0 ? name : name + " (#" + (named + 1) + ")", Luid = luid });
      }
    } catch { }
    finally { if (made != null) System.Runtime.InteropServices.Marshal.ReleaseComObject(made); }
    return list;
  }
  [System.Runtime.InteropServices.DllImport("dxgi.dll")] static extern int CreateDXGIFactory1(ref Guid iid, [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.IUnknown)] out object factory);
  [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
  struct AdapterDesc {
    [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
    public uint VendorId, DeviceId, SubSysId, Revision; public UIntPtr VideoMemory, SystemMemory, SharedMemory; public uint LuidLow; public int LuidHigh; public uint Flags;
  }
  // the methods before the ones used only hold their places in the COM tables
  [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.Guid("770aae78-f26f-4dba-a829-253c83d1b387"), System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown)]
  interface IDXGIFactory1 {
    void SetPrivateData(); void SetPrivateDataInterface(); void GetPrivateData(); void GetParent();
    void EnumAdapters(); void MakeWindowAssociation(); void GetWindowAssociation(); void CreateSwapChain(); void CreateSoftwareAdapter();
    [System.Runtime.InteropServices.PreserveSig] int EnumAdapters1(uint index, out IDXGIAdapter1 adapter);
  }
  [System.Runtime.InteropServices.ComImport, System.Runtime.InteropServices.Guid("29038f61-3839-4626-91fd-086879011a05"), System.Runtime.InteropServices.InterfaceType(System.Runtime.InteropServices.ComInterfaceType.InterfaceIsIUnknown)]
  interface IDXGIAdapter1 {
    void SetPrivateData(); void SetPrivateDataInterface(); void GetPrivateData(); void GetParent();
    void EnumOutputs(); void GetDesc(); void CheckInterfaceSupport();
    [System.Runtime.InteropServices.PreserveSig] int GetDesc1(out AdapterDesc desc);
  }
  static void Json(HttpListenerContext c, int status, string body) {
    var b = System.Text.Encoding.UTF8.GetBytes(body); c.Response.StatusCode = status; c.Response.ContentType = "application/json";
    c.Response.Headers["Cache-Control"] = "no-store"; c.Response.ContentLength64 = b.Length; c.Response.OutputStream.Write(b, 0, b.Length); c.Response.Close();
  }
  // this page only: the Host header (DNS rebinding), and for POSTs the Origin plus a custom header (another site's
  // request would need a CORS preflight, which is never answered)
  sealed class NetplayRoom {
    public WebSocket Host, Guest;
    public readonly TaskCompletionSource<bool> HostStarted = new TaskCompletionSource<bool>();
    public readonly TaskCompletionSource<bool> Ready = new TaskCompletionSource<bool>();
  }
  static readonly Dictionary<Guid, NetplayRoom> NetplayRooms = new Dictionary<Guid, NetplayRoom>();
  static async void RelayNetplay(HttpListenerContext c) {
    Guid id;
    bool host = c.Request.QueryString["role"] == "host";
    if (!c.Request.IsWebSocketRequest || c.Request.Headers["Origin"] != "http://" + c.Request.Headers["Host"]
        || !Guid.TryParseExact(c.Request.QueryString["room"], "D", out id)
        || (!host && c.Request.QueryString["role"] != "guest")) {
      c.Response.StatusCode = 400; c.Response.Close(); return;
    }
    WebSocket socket = null;
    NetplayRoom room = null;
    try {
      socket = (await c.AcceptWebSocketAsync(null)).WebSocket;
      lock (NetplayRooms) {
        NetplayRoom found;
        if (host && NetplayRooms.Count < 16 && !NetplayRooms.ContainsKey(id)) {
          room = new NetplayRoom { Host = socket };
          NetplayRooms.Add(id, room);
        } else if (!host && NetplayRooms.TryGetValue(id, out found) && found.Guest == null) {
          room = found;
          room.Guest = socket;
        }
      }
      if (room == null) {
        await socket.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, "Room unavailable", CancellationToken.None);
        return;
      }
      if (host) {
        await SendNetplay(socket, "waiting");
      } else {
        await SendNetplay(socket, "guest");
        room.Ready.TrySetResult(true);
      }

      var bytes = new byte[512];
      var buffer = new ArraySegment<byte>(bytes);
      using (var lifetime = new CancellationTokenSource(TimeSpan.FromHours(6))) {   // a room lasts a whole session of rematches
        if (host) {
          // Watch the socket even while a guest has yet to arrive.
          var early = socket.ReceiveAsync(buffer, lifetime.Token);
          if (await Task.WhenAny(room.Ready.Task, early) == early) return;
          await SendNetplay(socket, "host");
          room.HostStarted.TrySetResult(true);
          var first = await early;
          if (!await ForwardNetplay(room.Guest, bytes, first, lifetime.Token)) return;
        } else {
          // Wait until the host's control messages are sent before forwarding.
          if (!await room.HostStarted.Task) return;
        }
        while (await ForwardNetplay(host ? room.Guest : room.Host, bytes,
            await socket.ReceiveAsync(buffer, lifetime.Token), lifetime.Token)) { }
      }
    } catch (Exception) {
      // Closing either endpoint ends this two-player session.
    } finally {
      if (room != null) {
        lock (NetplayRooms) NetplayRooms.Remove(id);
        room.HostStarted.TrySetResult(false);
        room.Host.Abort();
        if (room.Guest != null) room.Guest.Abort();
      }
      if (socket != null) socket.Dispose();
    }
  }
  static Task SendNetplay(WebSocket socket, string text) {
    var bytes = System.Text.Encoding.UTF8.GetBytes("\"" + text + "\"");
    return socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, CancellationToken.None);
  }
  static async Task<bool> ForwardNetplay(WebSocket peer, byte[] bytes, WebSocketReceiveResult message, CancellationToken token) {
    if (message.MessageType != WebSocketMessageType.Text || !message.EndOfMessage || message.Count == 0) return false;
    await peer.SendAsync(new ArraySegment<byte>(bytes, 0, message.Count), WebSocketMessageType.Text, true, token);
    return true;
  }

  static bool Ours(HttpListenerContext c, bool post) {
    string h = c.Request.Headers["Host"], o = c.Request.Headers["Origin"];
    bool host = h == "localhost:" + port || h == "127.0.0.1:" + port;
    if (!post) return host && (o == null || o == "http://localhost:" + port || o == "http://127.0.0.1:" + port);
    return host && (o == "http://localhost:" + port || o == "http://127.0.0.1:" + port) && c.Request.Headers["X-KI-Ultimate"] == "1";
  }
  static readonly System.Text.RegularExpressions.Regex Address = new System.Text.RegularExpressions.Regex(@"^(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9][A-Za-z0-9.\-]{0,252})(:[0-9]{1,5})?$");
  static void UltraCombo(HttpListenerContext c, string op) {
    bool post = c.Request.HttpMethod == "POST";
    if (!Ours(c, post)) { Json(c, 403, "{\"ok\":false,\"error\":\"refused\"}"); return; }
    var q = c.Request.QueryString;
    if (op == "status" && !post) { string e = FindUltraCombo(); Json(c, 200, "{\"ok\":true,\"found\":" + (e != null ? "true" : "false") + ",\"path\":" + Js(e) + "}"); return; }
    if (op == "path" && post) {
      string e = UcExe(q["p"]);
      if (e == null) { Json(c, 200, "{\"ok\":false,\"error\":\"No UltraCombo.exe there.\"}"); return; }
      File.WriteAllText(UcConfig, e); Json(c, 200, "{\"ok\":true,\"found\":true,\"path\":" + Js(e) + "}"); return;
    }
    if (op == "launch" && post) {
      string exe = FindUltraCombo(), game = q["game"], mode = q["mode"], addr = q["addr"] ?? "", hp = q["port"] ?? "";
      if (exe == null) { Json(c, 200, "{\"ok\":false,\"error\":\"UltraCombo not found.\"}"); return; }
      if (game != "ki1" && game != "ki2") { Json(c, 400, "{\"ok\":false,\"error\":\"bad game\"}"); return; }
      string args = "--game " + game;
      if (mode == "host") {
        int n; if (hp != "") { if (!int.TryParse(hp, out n) || n < 1 || n > 65535) { Json(c, 400, "{\"ok\":false,\"error\":\"bad port\"}"); return; } args += " --host " + n; } else args += " --host";
      } else if (mode == "join") {
        var m = Address.Match(addr); int n;
        if (!m.Success || (m.Groups[2].Success && (!int.TryParse(m.Groups[2].Value.Substring(1), out n) || n < 1 || n > 65535))) { Json(c, 400, "{\"ok\":false,\"error\":\"bad address\"}"); return; }
        args += " --join " + addr;
      } else if (mode != "open") { Json(c, 400, "{\"ok\":false,\"error\":\"bad mode\"}"); return; }
      var si = new System.Diagnostics.ProcessStartInfo(exe, args); si.UseShellExecute = false; si.WorkingDirectory = Path.GetDirectoryName(exe);
      System.Diagnostics.Process.Start(si);
      Json(c, 200, "{\"ok\":true,\"args\":" + Js(args) + "}"); return;
    }
    if (op == "browse" && post) {
      string picked = Browse(); if (picked == "") { Json(c, 200, "{\"ok\":false,\"error\":\"Another file window is already open.\"}"); return; }
      if (picked == null) { Json(c, 200, "{\"ok\":false,\"cancelled\":true}"); return; }
      string e = UcExe(picked);
      if (e == null) { Json(c, 200, "{\"ok\":false,\"error\":\"That isn't UltraCombo.exe.\"}"); return; }
      File.WriteAllText(UcConfig, e); Json(c, 200, "{\"ok\":true,\"found\":true,\"path\":" + Js(e) + "}"); return;
    }
    Json(c, 404, "{\"ok\":false,\"error\":\"unknown\"}");
  }
  // Restart (Online Matches > Arcade Netplay > Restart Server, for netplay launch failures): start a fresh copy of
  // this script in its own window (it waits for this one to let go of the port), answer, then exit this process.
  static void CustomPacks(HttpListenerContext c) {
    if (c.Request.HttpMethod != "GET") { Json(c, 405, "[]"); return; }
    var folders = new List<string>();
    string packs = Path.Combine(root, "Custom Characters and Stages");
    if (Directory.Exists(packs)) foreach (string folder in Directory.GetDirectories(packs)) {
      if (File.Exists(Path.Combine(folder, "pack.json"))) folders.Add(Js(Path.GetFileName(folder)));
    }
    Json(c, 200, "[" + String.Join(",", folders) + "]");
  }

  static readonly object ImporterLock = new object();
  static System.Diagnostics.Process importer;
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  static void LaunchImporter(HttpListenerContext c) {
    string script = Path.Combine(root, "tools", "add-fighter.ps1");
    // GET: can the converter be opened from here? (the lab greys out Add a Fighter when it can't)
    if (c.Request.HttpMethod == "GET") {
      Json(c, 200, "{\"ok\":true,\"available\":" + (c.Request.IsLocal && File.Exists(script) ? "true" : "false") + "}"); return;
    }
    if (c.Request.HttpMethod != "POST" || !c.Request.IsLocal || !Ours(c, true)) {
      Json(c, 403, "{\"ok\":false,\"error\":\"Local menu access required.\"}"); return;
    }
    if (!File.Exists(script)) {
      Json(c, 404, "{\"ok\":false,\"error\":\"The converter is missing from this installation.\"}"); return;
    }
    lock (ImporterLock) {
      if (importer != null && !importer.HasExited) {
        // it may be minimized: bring it back in front of the game
        importer.Refresh(); IntPtr window = importer.MainWindowHandle;
        if (window != IntPtr.Zero) { ShowWindow(window, 9); SetForegroundWindow(window); }
        Json(c, 200, "{\"ok\":true,\"alreadyOpen\":true}"); return;
      }
      if (importer != null) { importer.Dispose(); importer = null; }
      try {
        string powershell = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe");
        var start = new System.Diagnostics.ProcessStartInfo(powershell,
          "-NoProfile -STA -ExecutionPolicy Bypass -File \"" + script + "\"");
        start.WorkingDirectory = root; start.UseShellExecute = false; start.CreateNoWindow = true;
        importer = System.Diagnostics.Process.Start(start);
      } catch (Exception error) {
        Json(c, 500, "{\"ok\":false,\"error\":" + Js(error.Message) + "}"); return;
      }
    }
    Json(c, 200, "{\"ok\":true}");
  }

  static readonly object WorkshopBakeLock = new object();
  static readonly System.Text.RegularExpressions.Regex WorkshopName = new System.Text.RegularExpressions.Regex(@"^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}\z");
  static void BakeWorkshop(HttpListenerContext c) {
    if (c.Request.HttpMethod != "POST" || !c.Request.IsLocal || !Ours(c, true)) {
      Json(c, 403, "{\"ok\":false,\"error\":\"Local Workshop access required.\"}"); return;
    }
    string name = c.Request.QueryString["name"];
    if (name == null || !WorkshopName.IsMatch(name)) {
      Json(c, 400, "{\"ok\":false,\"error\":\"Enter a valid fighter name.\"}"); return;
    }
    long length = c.Request.ContentLength64;
    if (length < 20 || length > 128 * 1024 * 1024) {
      Json(c, 413, "{\"ok\":false,\"error\":\"Upload a GLB of up to 128 MiB.\"}"); return;
    }
    if (!Monitor.TryEnter(WorkshopBakeLock)) {
      Json(c, 409, "{\"ok\":false,\"error\":\"A fighter is already baking.\"}"); return;
    }
    try {
      string script = Path.Combine(root, "tools", "bake-workshop-upload.js");
      var start = new System.Diagnostics.ProcessStartInfo(FindNode() ?? "node.exe", "\"" + script + "\" \"" + name + "\"");
      start.WorkingDirectory = root; start.CreateNoWindow = true; start.UseShellExecute = false;
      start.RedirectStandardInput = start.RedirectStandardOutput = start.RedirectStandardError = true;
      using (var child = System.Diagnostics.Process.Start(start)) {
        var output = child.StandardOutput.ReadToEndAsync();
        var errors = child.StandardError.ReadToEndAsync();
        try { c.Request.InputStream.CopyTo(child.StandardInput.BaseStream); }
        finally { child.StandardInput.Close(); }
        child.WaitForExit();
        if (child.ExitCode != 0) {
          string detail = (errors.Result.Length > 0 ? errors.Result : output.Result).Trim();
          Json(c, 422, "{\"ok\":false,\"error\":" + Js(detail.Length > 0 ? detail : "The fighter could not be baked.") + "}"); return;
        }
      }
      Json(c, 200, "{\"ok\":true}");
    } catch (Exception error) {
      Json(c, 500, "{\"ok\":false,\"error\":" + Js(error.Message) + "}");
    } finally {
      Monitor.Exit(WorkshopBakeLock);
    }
  }

  // Lab › Voice & Sound Banks: a fighter's custom sound folder, Custom Characters and Stages/Sounds/<fighter id>/
  // (ki1_jago, ki2_maya ...), served like the rest of that folder. GET <id>: its audio files (relative paths) and
  // whether sounds.json is there. POST <id>/open: make the folder and open it in Explorer. POST <id>: write the body
  // (the editor's sounds.json, at most 256 KB) to sounds.json. Writing and opening are for this computer only.
  static readonly System.Text.RegularExpressions.Regex SoundFighter = new System.Text.RegularExpressions.Regex(@"^ki[12]_[a-z0-9_]{1,40}$");
  static readonly string[] SoundTypes = { ".wav", ".ogg", ".mp3", ".flac", ".m4a", ".webm" };
  static void CustomSounds(HttpListenerContext c, string rest) {
    bool post = c.Request.HttpMethod == "POST", open = rest.EndsWith("/open");
    string id = open ? rest.Substring(0, rest.Length - 5) : rest;
    if (!SoundFighter.IsMatch(id)) { Json(c, 400, "{\"ok\":false,\"error\":\"Unknown fighter.\"}"); return; }
    if (!Ours(c, post) || post && !c.Request.IsLocal) { Json(c, 403, "{\"ok\":false,\"error\":\"Local menu access required.\"}"); return; }
    string rel = "Custom Characters and Stages/Sounds/" + id + "/", dir = Path.Combine(root, "Custom Characters and Stages", "Sounds", id);
    if (!post) {
      var files = new List<string>();
      if (Directory.Exists(dir)) foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) {
        if (Array.IndexOf(SoundTypes, Path.GetExtension(f).ToLowerInvariant()) < 0) continue;
        files.Add(Js(f.Substring(dir.Length + 1).Replace('\\', '/'))); if (files.Count >= 1000) break;
      }
      files.Sort(StringComparer.OrdinalIgnoreCase);
      Json(c, 200, "{\"ok\":true,\"folder\":" + Js(rel) + ",\"exists\":" + (Directory.Exists(dir) ? "true" : "false") + ",\"json\":" + (File.Exists(Path.Combine(dir, "sounds.json")) ? "true" : "false") + ",\"local\":" + (c.Request.IsLocal ? "true" : "false") + ",\"files\":[" + String.Join(",", files) + "]}");
      return;
    }
    try {
      Directory.CreateDirectory(dir);
      if (open) { System.Diagnostics.Process.Start("explorer.exe", "\"" + dir + "\""); Json(c, 200, "{\"ok\":true}"); return; }
      if (c.Request.ContentLength64 > 262144) { Json(c, 413, "{\"ok\":false,\"error\":\"sounds.json is too large.\"}"); return; }
      string body; using (var r = new StreamReader(c.Request.InputStream, System.Text.Encoding.UTF8)) body = r.ReadToEnd();
      if (body.Length > 262144 || !body.TrimStart().StartsWith("{")) { Json(c, 400, "{\"ok\":false,\"error\":\"Not a sounds.json.\"}"); return; }
      File.WriteAllText(Path.Combine(dir, "sounds.json"), body, new System.Text.UTF8Encoding(false));
      Json(c, 200, "{\"ok\":true}");
    } catch (Exception error) { Json(c, 500, "{\"ok\":false,\"error\":" + Js(error.Message) + "}"); }
  }

  static void Restart(HttpListenerContext c) {
    if (c.Request.HttpMethod != "POST" || !Ours(c, true)) { Json(c, 403, "{\"ok\":false,\"error\":\"refused\"}"); return; }
    string script = Path.Combine(root, "serve.ps1").Replace("'", "''");
    // the new copy waits (up to 20 s) until this process has let go of the port, then starts; -NoExit keeps its window
    // open with the reason if it still can't start
    string wait = "for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 500; try { $l = New-Object Net.HttpListener; $l.Prefixes.Add('http://localhost:" + port + "/'); $l.Start(); $l.Close(); break } catch { } }; ";
    var si = new System.Diagnostics.ProcessStartInfo("powershell.exe",
      "-NoExit -NoProfile -ExecutionPolicy Bypass -Command \"" + wait + "& '" + script + "' -Port " + port + " -NoBrowser\"");
    si.UseShellExecute = true; si.WorkingDirectory = root;
    System.Diagnostics.Process.Start(si);
    Json(c, 200, "{\"ok\":true}");
    new Thread(() => { Thread.Sleep(300); System.Diagnostics.Process.GetCurrentProcess().Kill(); }).Start();
  }
  // Windows' own Open window (File Explorer style), on its own STA thread, above the browser. null = cancelled,
  // "" = one is already open.
  static int browsing;
  static string Browse() {
    if (Interlocked.Exchange(ref browsing, 1) == 1) return "";
    string result = null, start = null;
    try { string f = FindUltraCombo(); start = f != null ? Path.GetDirectoryName(f) : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"); } catch (Exception) { }
    var t = new Thread(() => {
      try {
        System.Windows.Forms.Application.EnableVisualStyles();
        using (var owner = new System.Windows.Forms.Form()) using (var d = new System.Windows.Forms.OpenFileDialog()) {
          owner.TopMost = true; owner.ShowInTaskbar = false; owner.FormBorderStyle = System.Windows.Forms.FormBorderStyle.None; owner.Opacity = 0;
          owner.StartPosition = System.Windows.Forms.FormStartPosition.CenterScreen; owner.Size = new System.Drawing.Size(1, 1);
          owner.Show(); owner.Activate();
          d.Title = "KI Ultimate: find UltraCombo.exe"; d.Filter = "UltraCombo (UltraCombo.exe)|UltraCombo.exe|Programs (*.exe)|*.exe";
          d.CheckFileExists = true; d.Multiselect = false; d.RestoreDirectory = true;
          if (start != null && Directory.Exists(start)) d.InitialDirectory = start;
          if (d.ShowDialog(owner) == System.Windows.Forms.DialogResult.OK) result = d.FileName;
        }
      } catch (Exception) { result = null; }
    });
    t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start(); t.Join();
    Interlocked.Exchange(ref browsing, 0);
    return result;
  }
}
'@
# One browser tab per launch: a server already running on this port (Play KI Ultimate.bat clicked again) is just opened;
# otherwise the browser opens once and this window becomes the server.
# The port being taken is only reused when it is THIS copy's server. Another copy left running (an older download, a
# copy since moved or reinstalled elsewhere) would otherwise be opened instead: its own files, no version.json, no
# updater, game files not found, and reinstalling would change nothing. Another program on the port is reported too.
function Get-KIServerInfo {
    try {
        $req = [Net.HttpWebRequest]::Create("http://localhost:$Port/api/server/info"); $req.Timeout = 3000; $req.ReadWriteTimeout = 3000
        $res = $req.GetResponse(); try { $text = (New-Object IO.StreamReader($res.GetResponseStream())).ReadToEnd() } finally { $res.Close() }
        $info = $text | ConvertFrom-Json; if ($info.app -eq 'ki-ultimate') { return $info }
    } catch [Net.WebException] {
        # an older KI Ultimate server has no /api/server/info (404) but does serve the game's page
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) {
            try { $page = (New-Object Net.WebClient).DownloadString("http://localhost:$Port/"); if ($page -match 'KI Ultimate') { return [pscustomobject]@{ app = 'ki-ultimate'; root = $null } } } catch { }
        }
    } catch { }
    return $null
}
# KI Ultimate server windows (serve.ps1) other than this one, with the folder each runs from
function Get-KIServerProcesses {
    try {
        Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction Stop |
            Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'serve\.ps1' } |
            ForEach-Object { $m = [regex]::Match($_.CommandLine, '"([^"]*serve\.ps1)"|''([^'']*serve\.ps1)''|(\S*serve\.ps1)'); $pm = [regex]::Match($_.CommandLine, '-Port\s+(\d+)'); $file = $m.Groups[1].Value + $m.Groups[2].Value + $m.Groups[3].Value; [pscustomobject]@{ Id = $_.ProcessId; Script = $file; Port = $(if ($pm.Success) { [int]$pm.Groups[1].Value } elseif (Split-Path -Parent $file) { Get-KIDefaultPort (Split-Path -Parent $file) } else { 8643 }) } }
    } catch { @() }
}
$running = $false; $probeError = $null
try { $probe = New-Object Net.HttpListener; $probe.Prefixes.Add("http://localhost:$Port/"); $probe.Start(); $probe.Close() } catch { $running = $true; $probeError = $_.Exception.Message }
if ($running) {
    $info = Get-KIServerInfo
    $same = $info -and $info.root -and ([IO.Path]::GetFullPath($info.root).TrimEnd([char]92) -ieq [IO.Path]::GetFullPath($Root).TrimEnd([char]92))
    if ($same) {
        Write-Host "KI Ultimate is already running on port $Port (its window is open): opening it in the browser."
        if (-not $NoBrowser) { Start-Process "http://localhost:$Port/$Page" }
        Start-Sleep -Seconds 2
        return
    }
    Write-Host ''
    if ($info) {
        $where = if ($info.root) { "from $($info.root)" } else { 'from an older copy' }
        Write-Host "Another copy of KI Ultimate is already running on port $Port, $where."
        Write-Host "This copy is in $Root. Opening the other one would play its files, not these."
        $self = $MyInvocation.MyCommand.Path
        # the window serving this port: the one the server names (newer copies), else the ones started on this port
        $others = @(Get-KIServerProcesses | Where-Object { $_.Script -ine $self -and $(if ($info.pid) { $_.Id -eq $info.pid } else { $_.Port -eq $Port }) })
        if ($others.Count -and -not $NoBrowser) {
            $answer = Read-Host 'Close the other copy and start this one? (Y/N)'
            if ($answer -match '^\s*y') {
                foreach ($o in $others) { try { Stop-Process -Id $o.Id -ErrorAction Stop } catch { } }
                $free = $false
                for ($i = 0; $i -lt 20 -and -not $free; $i++) { Start-Sleep -Milliseconds 500; try { $p2 = New-Object Net.HttpListener; $p2.Prefixes.Add("http://localhost:$Port/"); $p2.Start(); $p2.Close(); $free = $true } catch { } }
                if (-not $free) { Write-Host "Port $Port is still in use. Close the other KI Ultimate window yourself, then start again."; Read-Host 'Press Enter to close'; return }
                $running = $false
            }
        }
        if ($running) {
            Write-Host "Close the other KI Ultimate window (or restart the PC), then start KI Ultimate again."
            if (-not $NoBrowser) { Read-Host 'Press Enter to close' }
            return
        }
    } else {
        Write-Host "KI Ultimate cannot start: port $Port is in use by another program, or Windows has reserved it."
        if ($probeError) { Write-Host "($probeError)" }
        Write-Host "Close the program using it, or restart the PC, then start KI Ultimate again."
        if (-not $NoBrowser) { Read-Host 'Press Enter to close' }
        return
    }
}
# An update or repair that was cut off (power loss, crash) is undone before anything reads the game files, and before
# the server's own code (KIPak.cs) is loaded, since it may be one of the files being swapped. Recovery runs from the
# copy of the updater the update made in .update\bootstrap (the installed one may be half replaced).
$journal = Join-Path $Root '.update\journal.json'
if (Test-Path -LiteralPath $journal) {
    $node = Join-Path $Root '..\runtime\node\node.exe'
    if (-not (Test-Path -LiteralPath $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
    $updater = Join-Path $Root '.update\bootstrap\tools\updater\updater.js'
    if (-not (Test-Path -LiteralPath $updater)) { $updater = Join-Path $Root 'tools\updater\updater.js' }
    if ($node -and (Test-Path -LiteralPath $updater)) { Write-Host 'Undoing an interrupted update...'; & $node $updater recover --root $Root | Out-Null }
    if (Test-Path -LiteralPath $journal) {
        $why = if ($node) { 'Some files could not be put back yet: close every program that may be using the game''s files, then start KI Ultimate again.' } else { 'Node.js was not found to undo it; run the installer again.' }
        Write-Host "An update was interrupted and the game is not ready to run. $why"
        if (-not $NoBrowser) { Read-Host 'Press Enter to close' }
        return
    }
}
# the KIPAK reader + virtual filesystem (packages, patches, mods) is compiled in with the server
$kipak = Join-Path $Root 'tools\kipak\KIPak.cs'
if (-not (Test-Path -LiteralPath $kipak)) { Write-Host "Missing $kipak (part of the game: repair the installation)."; Read-Host 'Press Enter to close'; return }
Add-Type -TypeDefinition ($serverSource + "`n" + [IO.File]::ReadAllText($kipak)) -ReferencedAssemblies System.Windows.Forms, System.Drawing, System.Web.Extensions
Write-Host "KI Ultimate: http://localhost:$Port/  (close this window to stop)"
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/$Page" }
try { [KIServe]::Run($Root, $Out, $Disk, $Port) }
catch { Write-Host "Could not start the server on port ${Port}: $($_.Exception.Message)"; if (-not $NoBrowser) { Read-Host 'Press Enter to close' } }
