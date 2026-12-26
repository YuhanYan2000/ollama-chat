using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Ollama Chat")]
[assembly: System.Reflection.AssemblyProduct("本地对话")]
[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]

internal static class Launcher
{
    const string ChatUrl = "http://127.0.0.1:3210/";
    const string EngineUrl = "http://127.0.0.1:11434";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Project = Path.Combine(Root, "ollama-chat");

    static void Log(string message)
    {
        try
        {
            Directory.CreateDirectory(Path.Combine(Root, "cache"));
            File.AppendAllText(Path.Combine(Root, "cache", "ollama-chat-launcher.log"),
                DateTime.Now.ToString("o") + " pid=" + Process.GetCurrentProcess().Id + " " + message + Environment.NewLine);
        }
        catch { /* Diagnostics must never block launching. */ }
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool check = Array.IndexOf(args, "--check") >= 0;
        Log("start check=" + check);
        try
        {
            using (var gate = new Mutex(false, @"Local\LLM.OllamaChat.Start.3210"))
            {
                try { if (!gate.WaitOne(0)) { Log("mutex busy, exiting"); return 0; } }
                catch (AbandonedMutexException) { /* The previous launcher already exited. */ }
                Log("mutex acquired");
                try
                {
                    string browser = ResolveBrowser();
                    string node = ResolveNode();
                    string engine = Path.Combine(Root, "apps", "ollama", "ollama.exe");
                    RequireFile(engine);
                    RequireFile(Path.Combine(Project, "server", "index.ts"));
                    RequireFile(Path.Combine(Project, "node_modules", "tsx", "package.json"));
                    string page = Path.Combine(Project, "dist", "index.html");
                    if (check)
                    {
                        RequireFile(page);
                        return 0;
                    }
                    if (!File.Exists(page))
                    {
                        RequireFile(Path.Combine(Project, "node_modules", "vite", "bin", "vite.js"));
                        using (var build = Process.Start(Background(node, "node_modules/vite/bin/vite.js build", Project)))
                        {
                            build.WaitForExit();
                            if (build.ExitCode != 0 || !File.Exists(page))
                                throw new Exception("界面构建失败，请在 ollama-chat 目录中检查 pnpm build 的输出。");
                        }
                    }
                    Log("dependencies ok; starting/checking services");
                    var ollama = Background(engine, "serve", Root);
                    ollama.EnvironmentVariables["OLLAMA_MODELS"] = Path.Combine(Root, "models", "ollama");
                    ollama.EnvironmentVariables["OLLAMA_HOST"] = "127.0.0.1:11434";
                    ollama.EnvironmentVariables["OLLAMA_CONTEXT_LENGTH"] = "4096";
                    ollama.EnvironmentVariables["OLLAMA_NUM_PARALLEL"] = "1";
                    ollama.EnvironmentVariables["OLLAMA_MAX_LOADED_MODELS"] = "1";
                    ollama.EnvironmentVariables["OLLAMA_NO_CLOUD"] = "1";
                    var chat = Background(node, "--import tsx server/index.ts", Project);
                    chat.EnvironmentVariables["OLLAMA_CHAT_PORT"] = "3210";
                    chat.EnvironmentVariables["OLLAMA_CHAT_OLLAMA_URL"] = EngineUrl;
                    chat.EnvironmentVariables["OLLAMA_CHAT_DATA_DIR"] = Path.Combine(Project, "data");
                    Ensure(ollama, 11434, "Ollama", EngineUrl + "/api/version", "version");
                    Log("ollama ready");
                    Ensure(chat, 3210, "聊天服务", ChatUrl + "api/status", "ollamaReachable");
                    Log("chat ready; opening window");
                    OpenWindow(browser);
                    Log("window requested");
                }
                finally { gate.ReleaseMutex(); }
            }
            return 0;
        }
        catch (Exception error)
        {
            Log("ERROR " + error.GetType().Name + ": " + error.Message);
            if (!check) MessageBox.Show(error.Message, "本地对话 · 启动失败",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static void RequireFile(string path)
    {
        if (!File.Exists(path)) throw new FileNotFoundException("找不到所需文件：\n" + path);
    }

    static string ResolveNode()
    {
        var paths = new List<string> { Path.Combine(Root, "apps", "node"), @"D:\node" };
        paths.AddRange((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
        foreach (var location in paths)
        {
            var directory = location.Trim().Trim('"');
            if (!Path.IsPathRooted(directory)) continue;
            string exe = Path.Combine(directory, "node.exe");
            if (File.Exists(exe) && FileVersionInfo.GetVersionInfo(exe).FileMajorPart >= 25) return exe;
        }
        throw new Exception("未找到 Node.js 25 或更高版本，请检查 D:\\node\\node.exe。");
    }

    static string ResolveBrowser()
    {
        foreach (var install in new[] {Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData})
        {
            foreach (string relative in new[] {
                @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" })
            {
                string file = Path.Combine(Environment.GetFolderPath(install), relative);
                if (File.Exists(file)) return file;
            }
        }
        return null;
    }

    static ProcessStartInfo Background(string file, string arguments, string directory)
    {
        return new ProcessStartInfo(file, arguments) {
            WorkingDirectory = directory, UseShellExecute = false,
            CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden
        };
    }

    static bool Ready(string url, string property)
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Proxy = null;
            req.AllowAutoRedirect = false;
            req.Timeout = req.ReadWriteTimeout = 2500;
            req.KeepAlive = false;
            using (var reply = (HttpWebResponse)req.GetResponse())
            using (var reader = new StreamReader(reply.GetResponseStream()))
            {
                var map = new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(reader.ReadToEnd());
                return map != null && map.ContainsKey(property) &&
                    (property == "version" ? map[property] is string : map[property] is bool && map.ContainsKey("models"));
            }
        }
        catch (WebException ex)
        {
            if (ex.Response != null) ex.Response.Close();
            return false;
        }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
    }

    static void Ensure(ProcessStartInfo info, int port, string name, string endpoint, string key)
    {
        if (Ready(endpoint, key)) return;
        using (var socket = new TcpClient())
        {
            try { socket.Connect(IPAddress.Loopback, port); }
            catch (SocketException e) { if (e.SocketErrorCode != SocketError.ConnectionRefused) throw; }
            if (socket.Connected)
            {
                if (Ready(endpoint, key)) return;
                throw new Exception("端口 " + port + " 已在使用，但未收到预期的 " + name + " 响应。请检查正在运行的服务。");
            }
        }
        using (var child = Process.Start(info))
        {
            var timer = Stopwatch.StartNew();
            while (timer.Elapsed < TimeSpan.FromSeconds(45))
            {
                if (Ready(endpoint, key)) return;
                if (child.WaitForExit(350))
                {
                    if (Ready(endpoint, key)) return;
                    throw new Exception(name + " 启动失败，退出码 " + child.ExitCode + "。请检查 " + info.FileName);
                }
            }
            throw new TimeoutException(name + " 暂时没有响应，请稍后再双击。端口：" + port);
        }
    }

    static void OpenWindow(string browser)
    {
        if (browser == null)
        {
            Process.Start(new ProcessStartInfo(ChatUrl) { UseShellExecute = true });
            return;
        }
        var profile = Path.Combine(Root, "cache", "ollama-chat-window");
        Directory.CreateDirectory(profile);
        string args = "--app=" + ChatUrl + " --user-data-dir=\"" + profile +
            "\" --no-first-run --no-default-browser-check --disable-sync --disable-background-networking --disable-extensions --window-size=1240,830";
        using (var app = Process.Start(new ProcessStartInfo(browser, args) {
            WorkingDirectory = Root, UseShellExecute = false
        })) { }
    }
}
