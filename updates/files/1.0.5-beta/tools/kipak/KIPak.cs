// KIPAK reader and virtual filesystem for the Windows server (serve.ps1 compiles this file together with its own C#,
// C# 5 / .NET Framework 4: no newer syntax). It mirrors tools/kipak/kipak.js (format) and tools/kipak/vfs.js (layers);
// docs/packaging/KIPAK-FORMAT.md and docs/packaging/VFS.md are the specification, test/kipak-vfs.js checks that both
// servers answer every path the same way.
namespace KIPakLib {
  using System;
  using System.Collections.Generic;
  using System.IO;
  using System.IO.Compression;
  using System.Runtime.InteropServices;
  using System.Security.Cryptography;
  using System.Text;
  using System.Web.Script.Serialization;

  public sealed class Entry {
    public string Path; public byte Method, Flags; public long Offset, Stored, Size; public uint Crc; public byte[] Sha256;
    public bool Deleted { get { return (Flags & 1) != 0; } }
  }

  public sealed class Package : IDisposable {
    public const uint Magic = 0x4b50494b; public const int HeaderSize = 128;
    public readonly string File; public readonly Dictionary<string, object> Meta;
    public readonly List<Entry> Entries = new List<Entry>();
    readonly Dictionary<string, Entry> byPath = new Dictionary<string, Entry>(StringComparer.Ordinal);
    readonly Dictionary<string, Entry> byFold = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);
    public readonly DateTime Modified;

    public Package(string file) {
      File = System.IO.Path.GetFullPath(file); Modified = System.IO.File.GetLastWriteTimeUtc(File);
      using (var fs = Open()) {
        long fileSize = fs.Length;
        if (fileSize < HeaderSize) throw Bad("too small to be a KIPAK package");
        byte[] h = ReadAt(fs, 0, HeaderSize);
        if (BitConverter.ToUInt32(h, 0) != Magic) throw Bad("not a KIPAK package (bad magic)");
        if (BitConverter.ToUInt16(h, 4) != 1) throw Bad("unsupported format version " + BitConverter.ToUInt16(h, 4));
        int headerSize = BitConverter.ToUInt16(h, 6);
        uint count = BitConverter.ToUInt32(h, 12);
        long indexOffset = (long)BitConverter.ToUInt64(h, 16), indexStored = (long)BitConverter.ToUInt64(h, 24), indexSize = (long)BitConverter.ToUInt64(h, 32);
        uint indexMethod = BitConverter.ToUInt32(h, 40);
        long dataStart = (long)BitConverter.ToUInt64(h, 80), declared = (long)BitConverter.ToUInt64(h, 88);
        if (headerSize < HeaderSize || declared != fileSize) throw Bad("file size does not match the header (truncated or appended to)");
        // unsigned values above long.MaxValue arrive negative; every bound is checked by subtraction (no overflow)
        if (dataStart < headerSize || indexOffset < dataStart || indexOffset > fileSize || indexStored < 0 || indexSize < 0 || indexSize > (1 << 30) || indexStored > (1 << 30) || indexStored > fileSize - indexOffset) throw Bad("index out of bounds");
        byte[] stored = ReadAt(fs, indexOffset, (int)indexStored), raw;
        if (indexMethod == 1) raw = Inflate(stored, (int)indexSize); else if (indexMethod == 0) raw = stored; else throw Bad("bad index method");
        byte[] want = new byte[32]; Array.Copy(h, 48, want, 0, 32);
        if (raw.Length != indexSize || !Same(Sha(raw), want)) throw Bad("index is corrupt (hash mismatch)");
        int o = 0; Need(raw, o, 4); int metaLen = (int)BitConverter.ToUInt32(raw, 0); o = 4; Need(raw, o, metaLen);
        try { Meta = new JavaScriptSerializer().DeserializeObject(Encoding.UTF8.GetString(raw, o, metaLen)) as Dictionary<string, object>; } catch (Exception) { throw Bad("bad metadata JSON"); }
        if (Meta == null) Meta = new Dictionary<string, object>();
        o += metaLen; byte[] prev = null;
        for (uint i = 0; i < count; i++) {
          Need(raw, o, 2); int pl = BitConverter.ToUInt16(raw, o); o += 2; Need(raw, o, pl + 64);
          byte[] pb = new byte[pl]; Array.Copy(raw, o, pb, 0, pl);
          var e = new Entry(); e.Path = Encoding.UTF8.GetString(raw, o, pl); o += pl;
          e.Method = raw[o]; e.Flags = raw[o + 1]; o += 4;
          e.Offset = (long)BitConverter.ToUInt64(raw, o); o += 8; e.Stored = (long)BitConverter.ToUInt64(raw, o); o += 8; e.Size = (long)BitConverter.ToUInt64(raw, o); o += 8;
          e.Crc = BitConverter.ToUInt32(raw, o); o += 4; e.Sha256 = new byte[32]; Array.Copy(raw, o, e.Sha256, 0, 32); o += 32;
          if (Vfs.Normalize(e.Path) != e.Path) throw Bad("bad entry path " + e.Path);
          if (!e.Deleted) {
            if (e.Method > 3) throw Bad("unknown method for " + e.Path);
            if (e.Offset < dataStart || e.Offset > indexOffset || e.Stored < 0 || e.Size < 0 || e.Stored > indexOffset - e.Offset) throw Bad("entry out of bounds: " + e.Path);
            if (e.Method == 0 && e.Stored != e.Size) throw Bad("stored entry size mismatch: " + e.Path);
          }
          if (prev != null && Compare(prev, pb) >= 0) throw Bad("index not sorted at " + e.Path);
          prev = pb;
          if (byFold.ContainsKey(e.Path)) throw Bad("duplicate path " + e.Path);
          Entries.Add(e); byPath[e.Path] = e; byFold[e.Path] = e;
        }
        if (o != raw.Length) throw Bad("trailing bytes in index");
      }
    }
    Exception Bad(string why) { return new InvalidDataException(System.IO.Path.GetFileName(File) + ": " + why); }
    static void Need(byte[] b, int o, int n) { if (n < 0 || o + n > b.Length) throw new InvalidDataException("index truncated"); }
    static int Compare(byte[] a, byte[] b) { int n = Math.Min(a.Length, b.Length); for (int i = 0; i < n; i++) if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1; return a.Length.CompareTo(b.Length); }
    public FileStream Open() { return new FileStream(File, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 65536); }
    public void Dispose() { }
    public Entry Find(string vpath) { Entry e; if (byPath.TryGetValue(vpath, out e)) return e; if (byFold.TryGetValue(vpath, out e)) return e; return null; }
    public IEnumerable<Entry> List(string prefix) { foreach (var e in Entries) if (e.Path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) yield return e; }

    public static byte[] ReadAt(Stream s, long offset, int length) {
      var b = new byte[length]; s.Seek(offset, SeekOrigin.Begin); int o = 0;
      while (o < length) { int n = s.Read(b, o, length - o); if (n <= 0) throw new EndOfStreamException(); o += n; }
      return b;
    }
    /** The whole entry, decompressed and checked against its CRC-32. */
    public byte[] Read(Entry e) {
      if (e.Deleted) throw new FileNotFoundException(e.Path);
      if (e.Size > 1024L * 1048576 || e.Stored > 1024L * 1048576) throw new InvalidDataException("entry too large to read whole: " + e.Path);
      byte[] stored; using (var fs = Open()) stored = ReadAt(fs, e.Offset, (int)e.Stored);
      byte[] data;
      switch (e.Method) {
        case 0: data = stored; break;
        case 1: data = Inflate(stored, (int)e.Size); break;
        case 2: data = Lz4.Decompress(stored, (int)e.Size); break;
        default: throw new NotSupportedException("Zstandard entries cannot be read by this server (repack with deflate): " + e.Path);
      }
      if (data.Length != e.Size || Crc32.Of(data) != e.Crc) throw new InvalidDataException("corrupt entry (CRC mismatch): " + e.Path);
      return data;
    }
    public bool VerifySha(Entry e) { return Same(Sha(Read(e)), e.Sha256); }
    public static byte[] Inflate(byte[] src, int size) {
      var out_ = new byte[size]; int o = 0;
      using (var z = new DeflateStream(new MemoryStream(src), CompressionMode.Decompress)) {
        while (o < size) { int n = z.Read(out_, o, size - o); if (n <= 0) break; o += n; }
        if (o != size || z.ReadByte() != -1) throw new InvalidDataException("inflated size mismatch");
      }
      return out_;
    }
    static byte[] Sha(byte[] b) { using (var s = SHA256.Create()) return s.ComputeHash(b); }
    static bool Same(byte[] a, byte[] b) { if (a.Length != b.Length) return false; for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true; }
  }

  public static class Crc32 {
    static readonly uint[] T = Make();
    static uint[] Make() { var t = new uint[256]; for (uint n = 0; n < 256; n++) { uint c = n; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xedb88320 ^ (c >> 1) : c >> 1; t[n] = c; } return t; }
    public static uint Of(byte[] b) { uint c = 0xffffffff; for (int i = 0; i < b.Length; i++) c = T[(c ^ b[i]) & 255] ^ (c >> 8); return c ^ 0xffffffff; }
  }

  // LZ4 block format decoder (same rules as tools/kipak/lz4.js), bounds-checked.
  public static class Lz4 {
    public static byte[] Decompress(byte[] src, int size) {
      var dst = new byte[size]; int ip = 0, op = 0;
      while (ip < src.Length) {
        int token = src[ip++], lit = token >> 4;
        if (lit == 15) { int b; do { if (ip >= src.Length) throw Bad(); b = src[ip++]; lit += b; } while (b == 255); }
        if (ip + lit > src.Length || op + lit > size) throw Bad();
        Buffer.BlockCopy(src, ip, dst, op, lit); ip += lit; op += lit;
        if (ip == src.Length) break;
        if (ip + 2 > src.Length) throw Bad();
        int offset = src[ip] | (src[ip + 1] << 8); ip += 2;
        if (offset == 0 || offset > op) throw Bad();
        int len = token & 15;
        if (len == 15) { int b; do { if (ip >= src.Length) throw Bad(); b = src[ip++]; len += b; } while (b == 255); }
        len += 4; if (op + len > size) throw Bad();
        int m = op - offset; for (int i = 0; i < len; i++) dst[op++] = dst[m++];
      }
      if (op != size) throw Bad();
      return dst;
    }
    static Exception Bad() { return new InvalidDataException("Malformed LZ4 block"); }
  }

  /** A path resolved to a loose file or a package entry. */
  public sealed class Hit { public string LayerId, Role, File; public Package Pkg; public Entry Entry; public long Size; public bool Deleted; }

  public sealed class Layer {
    public string Id, Kind, Role, Base, Prefix, Version; public Package Pkg; public bool AllowScripts, AllArcade;
    public Dictionary<string, object> Mod; public readonly HashSet<string> Refused = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    public Hit Lookup(string vp) {
      if (Kind == "mod") {
        if (string.Equals(vp, "mod.json", StringComparison.OrdinalIgnoreCase)) return null;
        if (Vfs.IsScript(vp) && !AllowScripts) { lock (Refused) Refused.Add(vp); return null; }
      }
      if (Pkg != null) { var e = Pkg.Find(vp); if (e == null) return null; var h = new Hit(); h.LayerId = Id; h.Role = Role; h.Pkg = Pkg; h.Entry = e; h.Size = e.Size; h.Deleted = e.Deleted; return h; }
      bool arcade = vp.StartsWith(Vfs.Arcade, StringComparison.OrdinalIgnoreCase);
      if (Prefix.Length > 0 && !arcade) return null;
      if (Prefix.Length == 0 && arcade && !AllArcade) return null;
      string rel = vp.Substring(Prefix.Length).Replace('/', System.IO.Path.DirectorySeparatorChar);
      string dir = Base.TrimEnd(System.IO.Path.DirectorySeparatorChar) + System.IO.Path.DirectorySeparatorChar;
      string f = System.IO.Path.GetFullPath(System.IO.Path.Combine(dir, rel));
      if (!f.StartsWith(dir, StringComparison.OrdinalIgnoreCase) || !System.IO.File.Exists(f) || ThroughLinks(dir, f)) return null;
      var hit = new Hit(); hit.LayerId = Id; hit.Role = Role; hit.File = f; hit.Size = new FileInfo(f).Length; return hit;
    }
    // A link (symbolic link or junction) inside a loose layer is never followed: it could reach outside the layer.
    // Folder answers are cached (cleared when the layers are rebuilt); the file itself is checked every time.
    internal static readonly Dictionary<string, bool> LinkFree = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
    // OneDrive (and Windows' own file compression) mark ordinary files and folders as reparse points too, so the attribute
    // alone is not enough: only a tag with the "name surrogate" bit stands for another place (test/kipak-onedrive.ps1).
    static bool IsLink(string p) {
      if ((System.IO.File.GetAttributes(p) & FileAttributes.ReparsePoint) == 0) return false;
      FindData d; IntPtr h = FindFirstFileW(p, out d);
      if (h == new IntPtr(-1)) return true;
      FindClose(h); return (d.Reserved0 & 0x20000000) != 0;   // Reserved0: the reparse tag
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct FindData {
      public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Created, Accessed, Written;
      public uint SizeHigh, SizeLow, Reserved0, Reserved1;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
      [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string ShortName;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileW(string name, out FindData data);
    [DllImport("kernel32.dll")] static extern bool FindClose(IntPtr handle);
    static bool ThroughLinks(string dir, string f) {
      try {
        if (IsLink(f)) return true;
        for (string d = System.IO.Path.GetDirectoryName(f); d != null && d.Length >= dir.Length; d = System.IO.Path.GetDirectoryName(d)) {
          bool free;
          lock (LinkFree) if (LinkFree.TryGetValue(d, out free)) { if (!free) return true; continue; }
          free = !IsLink(d);
          lock (LinkFree) { if (LinkFree.Count > 50000) LinkFree.Clear(); LinkFree[d] = free; }
          if (!free) return true;
        }
        return false;
      } catch (Exception) { return true; }
    }
  }

  public sealed class Vfs {
    public const string Arcade = "arcade/";
    public static readonly string[] Served = { "index.html", "netplay.html", "css/", "js/", "img/", "assets/", "audio/", "Stages/", "Custom Characters and Stages/", "video/" };
    public readonly string GameRoot, ArcadeOut, PackagesDir, ArcadePackages, ModsDir;
    public string Mode; public List<Layer> Layers = new List<Layer>(); public List<string> Warnings = new List<string>();
    readonly Dictionary<string, Hit> cache = new Dictionary<string, Hit>(StringComparer.OrdinalIgnoreCase);
    string stamp; DateTime checkedAt = DateTime.MinValue; readonly object gate = new object();

    public Vfs(string gameRoot, string arcadeOut) {
      GameRoot = System.IO.Path.GetFullPath(gameRoot); ArcadeOut = System.IO.Path.GetFullPath(arcadeOut);
      PackagesDir = System.IO.Path.Combine(GameRoot, "packages"); ModsDir = System.IO.Path.Combine(GameRoot, "mods");
      ArcadePackages = System.IO.Path.GetFullPath(System.IO.Path.Combine(ArcadeOut, "..", "packages"));
      Build();
    }
    public static string Normalize(string p) {
      if (p == null) return null;
      string s = p.Normalize(NormalizationForm.FormC).TrimStart('/');
      if (s.Length == 0 || Encoding.UTF8.GetByteCount(s) > 1024) return null;
      foreach (char ch in s) if (ch == '\\' || ch == ':' || ch == '*' || ch == '?' || ch == '"' || ch == '<' || ch == '>' || ch == '|' || ch < 0x20 || ch == 0x7f) return null;
      // same rules as kipak.js normalizePath: no trailing dot / space, no device names (NUL, CON, COM1...)
      foreach (string seg in s.Split('/')) if (seg == "" || seg == "." || seg == ".." || seg.EndsWith(".") || seg.EndsWith(" ") || WinDevice.IsMatch(seg)) return null;
      return s;
    }
    static readonly System.Text.RegularExpressions.Regex WinDevice = new System.Text.RegularExpressions.Regex(@"^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase | System.Text.RegularExpressions.RegexOptions.CultureInvariant);
    public static bool IsServed(string vp) {
      if (vp.StartsWith(Arcade, StringComparison.OrdinalIgnoreCase)) return true;
      foreach (string s in Served) if (s.EndsWith("/") ? vp.StartsWith(s, StringComparison.OrdinalIgnoreCase) : string.Equals(vp, s, StringComparison.OrdinalIgnoreCase)) return true;
      return false;
    }
    public static bool IsScript(string vp) {
      string e = System.IO.Path.GetExtension(vp).ToLowerInvariant();
      // files a browser can run script from (SVG and XML documents included); same list as vfs.js SCRIPT_EXT
      return e == ".js" || e == ".mjs" || e == ".cjs" || e == ".html" || e == ".htm" || e == ".xhtml" || e == ".xht" || e == ".wasm"
        || e == ".svg" || e == ".svgz" || e == ".xml" || e == ".xsl" || e == ".xslt";
    }
    static Dictionary<string, object> ReadJson(string file) {
      try { return System.IO.File.Exists(file) ? new JavaScriptSerializer().DeserializeObject(System.IO.File.ReadAllText(file)) as Dictionary<string, object> : null; } catch (Exception) { return null; }
    }
    static string Str(Dictionary<string, object> d, string k) { object v; return d != null && d.TryGetValue(k, out v) && v != null ? Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture) : null; }
    static readonly System.Text.RegularExpressions.Regex PakName = new System.Text.RegularExpressions.Regex(@"^[A-Za-z0-9._-]+\.kipak$");
    static readonly System.Text.RegularExpressions.Regex ModId = new System.Text.RegularExpressions.Regex(@"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$");

    string Stamp() {
      var sb = new StringBuilder();
      foreach (string f in new[] { System.IO.Path.Combine(PackagesDir, "packages.json"), System.IO.Path.Combine(ArcadePackages, "packages.json"), System.IO.Path.Combine(ModsDir, "mods.json") }) {
        var i = new FileInfo(f); sb.Append(f).Append(i.Exists ? i.LastWriteTimeUtc.Ticks + ":" + i.Length : "-").Append('|');
      }
      // a package replaced in place (same packages.json) must also remount
      foreach (string d in new[] { PackagesDir, ArcadePackages }) if (Directory.Exists(d)) { var paks = new List<string>(Directory.GetFiles(d, "*.kipak")); paks.Sort(StringComparer.Ordinal); foreach (string f in paks) { var i = new FileInfo(f); sb.Append(i.Name).Append(i.LastWriteTimeUtc.Ticks).Append(':').Append(i.Length).Append('|'); } }
      if (Directory.Exists(ModsDir)) { var names = new List<string>(Directory.GetFileSystemEntries(ModsDir)); names.Sort(StringComparer.Ordinal); foreach (string n in names) sb.Append(n).Append(System.IO.File.GetLastWriteTimeUtc(n).Ticks).Append('|'); }
      return sb.ToString();
    }
    Layer Mount(string file, string role, string version) {
      try { var l = new Layer(); l.Pkg = new Package(file); l.Kind = "package"; l.Role = role; l.Id = role + ":" + System.IO.Path.GetFileName(file); l.Version = version; return l; }
      catch (Exception e) { Warnings.Add("Package " + System.IO.Path.GetFileName(file) + " was not mounted: " + e.Message); return null; }
    }
    static int Cmp(string a, string b) { return SemVer.Compare(a ?? "0.0.0", b ?? "0.0.0"); }
    void Build() {
      var layers = new List<Layer>(); Warnings = new List<string>();
      var official = ReadJson(System.IO.Path.Combine(PackagesDir, "packages.json"));
      string env = Environment.GetEnvironmentVariable("KI_VFS_MODE");
      Mode = !string.IsNullOrEmpty(env) ? env : (Str(official, "mode") ?? "dev");
      var version = ReadJson(System.IO.Path.Combine(GameRoot, "version.json"));
      string gameVersion = Str(version, "version");
      if (Mode == "dev") layers.Add(LooseLayer("loose:dev", GameRoot, "", "dev"));
      // mods (mods/mods.json "enabled": ids or {id, allowScripts}), highest priority first
      var cfg = ReadJson(System.IO.Path.Combine(ModsDir, "mods.json")); object en;
      if (cfg != null && cfg.TryGetValue("enabled", out en) && en is object[]) {
        var mods = new List<KeyValuePair<double, Layer>>(); int order = 0;
        foreach (object item in (object[])en) {
          order++;
          var d = item as Dictionary<string, object>; string id = d != null ? Str(d, "id") : item as string;
          bool scripts = d != null && d.ContainsKey("allowScripts") && d["allowScripts"] is bool && (bool)d["allowScripts"];
          if (id == null || !ModId.IsMatch(id)) { Warnings.Add("Ignored a mod with an invalid id."); continue; }
          string pak = System.IO.Path.Combine(ModsDir, id + ".kipak"), dir = System.IO.Path.Combine(ModsDir, id);
          var l = new Layer(); l.Kind = "mod"; l.Role = "mod"; l.Id = "mod:" + id; l.AllowScripts = scripts; l.Prefix = ""; l.AllArcade = true;
          try {
            if (System.IO.File.Exists(pak)) { l.Pkg = new Package(pak); var me = l.Pkg.Find("mod.json"); l.Mod = me != null ? new JavaScriptSerializer().DeserializeObject(Encoding.UTF8.GetString(l.Pkg.Read(me))) as Dictionary<string, object> : l.Pkg.Meta; }
            else if (System.IO.File.Exists(System.IO.Path.Combine(dir, "mod.json"))) { l.Base = dir; l.Mod = ReadJson(System.IO.Path.Combine(dir, "mod.json")); }
            else { Warnings.Add("Mod \"" + id + "\" is enabled but not installed in mods/."); continue; }
          } catch (Exception e) { Warnings.Add("Mod \"" + id + "\" could not be opened: " + e.Message); continue; }
          if (l.Mod == null) { Warnings.Add("Mod \"" + id + "\" has no valid mod.json."); continue; }
          string range = Str(l.Mod, "gameVersions");
          if (gameVersion != null && range != null && !SemVer.Satisfies(gameVersion, range)) Warnings.Add("Mod \"" + id + "\" may not work: made for KI Ultimate " + range + ", this is " + gameVersion);
          double pr = 0; double.TryParse(Str(l.Mod, "priority") ?? "0", System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out pr);
          mods.Add(new KeyValuePair<double, Layer>(pr * 100000 - order, l));
        }
        mods.Sort((a, b) => b.Key.CompareTo(a.Key));
        foreach (var m in mods) layers.Add(m.Value);
      }
      object pk;
      if (official != null && official.TryGetValue("packages", out pk) && pk is object[]) {
        var patches = new List<Dictionary<string, object>>(); var bases = new List<Dictionary<string, object>>();
        foreach (object o in (object[])pk) { var d = o as Dictionary<string, object>; string f = Str(d, "file"); if (f == null || !PakName.IsMatch(f)) continue; (Str(d, "role") == "patch" ? patches : bases).Add(d); }
        patches.Sort((a, b) => Cmp(Str(b, "version"), Str(a, "version")));
        foreach (var d in patches) { var l = Mount(System.IO.Path.Combine(PackagesDir, Str(d, "file")), "patch", Str(d, "version")); if (l != null) layers.Add(l); }
        foreach (var d in bases) { var l = Mount(System.IO.Path.Combine(PackagesDir, Str(d, "file")), "base", null); if (l != null) layers.Add(l); }
      }
      if (Mode != "dev") layers.Add(LooseLayer("loose:install", GameRoot, "", "install"));
      // extracted data: loose out/ first (never hidden by an older package), then the packages made from it
      layers.Add(LooseLayer("loose:arcade", ArcadeOut, Arcade, "extracted"));
      var local = ReadJson(System.IO.Path.Combine(ArcadePackages, "packages.json"));
      if (local != null && local.TryGetValue("packages", out pk) && pk is object[])
        foreach (object o in (object[])pk) { string f = Str(o as Dictionary<string, object>, "file"); if (f == null || !PakName.IsMatch(f)) continue; var l = Mount(System.IO.Path.Combine(ArcadePackages, f), "extracted", null); if (l != null) layers.Add(l); }
      Layers = layers; cache.Clear(); lock (Layer.LinkFree) Layer.LinkFree.Clear(); stamp = Stamp();
    }
    static Layer LooseLayer(string id, string b, string prefix, string role) { var l = new Layer(); l.Id = id; l.Kind = "loose"; l.Base = b; l.Prefix = prefix; l.Role = role; return l; }
    /** Re-reads the package and mod lists when they changed (checked at most every 2 seconds). */
    public void Refresh(bool force) {
      lock (gate) {
        if (!force && (DateTime.UtcNow - checkedAt).TotalSeconds < 2) return;
        checkedAt = DateTime.UtcNow;
        if (force || Stamp() != stamp) Build();
      }
    }
    /** Every candidate for a path, highest first; winner is null when missing, deleted or not served. */
    public List<Hit> Candidates(string vp, out Hit winner, out string deletedBy) {
      winner = null; deletedBy = null; var all = new List<Hit>(); bool hidden = false;
      List<Layer> layers; lock (gate) layers = Layers;
      foreach (var l in layers) {
        Hit h = l.Lookup(vp); if (h == null) continue; all.Add(h);
        if (winner == null && !hidden) { if (h.Deleted) { hidden = true; deletedBy = l.Id; } else winner = h; }
      }
      return all;
    }
    public Hit Resolve(string vp) {
      Hit h; string d;
      if (Mode != "dev") lock (gate) if (cache.TryGetValue(vp, out h)) return h;
      Candidates(vp, out h, out d);
      if (Mode != "dev" && h != null && h.Pkg != null) lock (gate) { if (cache.Count > 200000) cache.Clear(); cache[vp] = h; }
      return h;
    }
    public List<string> List(string prefix) {
      var seen = new SortedDictionary<string, string>(StringComparer.Ordinal); var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase); var dead = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      List<Layer> layers; lock (gate) layers = Layers;
      foreach (var l in layers) {
        var paths = new List<string>(); var dels = new List<string>();
        if (l.Pkg != null) { foreach (var e in l.Pkg.List(prefix)) (e.Deleted ? dels : paths).Add(e.Path); }
        else {
          bool arcadePrefix = prefix.StartsWith(Arcade, StringComparison.OrdinalIgnoreCase);
          if (l.Prefix.Length > 0 && !(arcadePrefix || Arcade.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))) continue;
          if (l.Prefix.Length == 0 && arcadePrefix && !l.AllArcade) continue;
          string rel = l.Prefix.Length > 0 && arcadePrefix ? prefix.Substring(Arcade.Length) : (l.Prefix.Length > 0 ? "" : prefix);
          string dir = System.IO.Path.Combine(l.Base, rel.Contains("/") ? rel.Substring(0, rel.LastIndexOf('/')).Replace('/', System.IO.Path.DirectorySeparatorChar) : "");
          if (!Directory.Exists(dir)) continue;
          foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) {
            string vp = l.Prefix + f.Substring(l.Base.TrimEnd(System.IO.Path.DirectorySeparatorChar).Length + 1).Replace('\\', '/');
            if (vp.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) paths.Add(vp);
          }
        }
        foreach (string p in paths) {
          if (!IsServed(p) || dead.Contains(p)) continue;
          if (l.Kind == "mod" && ((IsScript(p) && !l.AllowScripts) || p.Equals("mod.json", StringComparison.OrdinalIgnoreCase))) continue;   // refused: lower layers still show
          if (keys.Add(p)) seen[p] = p;
        }
        foreach (string p in dels) if (!keys.Contains(p)) dead.Add(p);
      }
      return new List<string>(seen.Keys);
    }
  }

  public static class SemVer {
    static readonly System.Text.RegularExpressions.Regex Re = new System.Text.RegularExpressions.Regex(@"^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$");
    public static int Compare(string a, string b) {
      var x = Re.Match(a.Trim()); var y = Re.Match(b.Trim());
      if (!x.Success || !y.Success) return string.CompareOrdinal(a, b);
      for (int i = 1; i <= 3; i++) { long p = long.Parse(x.Groups[i].Value), q = long.Parse(y.Groups[i].Value); if (p != q) return p < q ? -1 : 1; }
      string pa = x.Groups[4].Value, pb = y.Groups[4].Value;
      if (pa == pb) return 0; if (pa == "") return 1; if (pb == "") return -1;
      string[] sa = pa.Split('.'), sb = pb.Split('.');
      for (int i = 0; i < Math.Max(sa.Length, sb.Length); i++) {
        if (i >= sa.Length) return -1; if (i >= sb.Length) return 1;
        long na, nb; bool da = long.TryParse(sa[i], out na), db = long.TryParse(sb[i], out nb);
        if (da && db) { if (na != nb) return na < nb ? -1 : 1; } else if (da) return -1; else if (db) return 1;
        else { int c = string.CompareOrdinal(sa[i], sb[i]); if (c != 0) return c < 0 ? -1 : 1; }
      }
      return 0;
    }
    // ranges as in tools/kipak/semver.js; the server only uses them for warnings, so unknown forms count as satisfied
    public static bool Satisfies(string v, string range) {
      try { return SatisfiesStrict(v, range); } catch (Exception) { return true; }
    }
    static bool SatisfiesStrict(string v, string range) {
      if (string.IsNullOrEmpty(range) || range.Trim() == "*") return true;
      foreach (string alt in range.Split(new[] { "||" }, StringSplitOptions.None)) {
        bool all = true;
        foreach (string tok0 in alt.Trim().Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries)) {
          string tok = tok0, op = "";
          foreach (string o in new[] { ">=", "<=", ">", "<", "=", "^", "~" }) if (tok.StartsWith(o)) { op = o; tok = tok.Substring(o.Length); break; }
          if (tok == "*" || tok == "x" || tok == "") continue;
          string[] p = tok.Split('.');
          bool partial = p.Length < 3 || p[1] == "x" || p[1] == "*" || p[2] == "x" || p[2] == "*";
          string lo, hi = null;
          if (partial) {
            int M = int.Parse(p[0]); bool hasMinor = p.Length > 1 && p[1] != "x" && p[1] != "*"; int m = hasMinor ? int.Parse(p[1]) : 0;
            lo = M + "." + m + ".0"; hi = !hasMinor || op == "^" ? (M + 1) + ".0.0" : M + "." + (m + 1) + ".0";
            if (op == ">=" || op == ">" || op == "<" || op == "<=") { if (!Check(v, op, lo)) all = false; continue; }
          } else if (op == "^") { lo = tok; int M = int.Parse(p[0]), m = int.Parse(p[1]), q = int.Parse(p[2].Split('-')[0]); hi = M > 0 ? (M + 1) + ".0.0" : m > 0 ? "0." + (m + 1) + ".0" : "0.0." + (q + 1); }
          else if (op == "~") { lo = tok; hi = p[0] + "." + (int.Parse(p[1]) + 1) + ".0"; }
          else { if (!Check(v, op == "" ? "=" : op, tok)) all = false; continue; }
          if (Compare(v, lo) < 0 || Compare(v, hi) >= 0) all = false;
        }
        if (all) return true;
      }
      return false;
    }
    static bool Check(string v, string op, string w) { int c = Compare(v, w); return op == ">=" ? c >= 0 : op == "<=" ? c <= 0 : op == ">" ? c > 0 : op == "<" ? c < 0 : c == 0; }
  }
}
