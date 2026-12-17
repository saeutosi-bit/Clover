using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Windows.Forms;

[assembly: AssemblyTitle("Клевер")]
[assembly: AssemblyProduct("Клевер")]
[assembly: AssemblyDescription("Браузер Клевер для Windows")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace Klever
{
    static class Bootstrap
    {
        internal static readonly Assembly Exe = Assembly.GetExecutingAssembly();
        internal static readonly string Folder = Path.GetDirectoryName(Exe.Location);
        internal static bool Test, Preview;
        internal static string Data, LaunchUrl;
        internal static int Result;

        [STAThread]
        static int Main(string[] args)
        {
            Test = args.Contains("--smoke-test");
            Preview = args.Contains("--preview");
            if (!Test && !Preview && args.Length == 1) LaunchUrl = args[0];
            Data = (Test || Preview)
                ? Path.Combine(Folder, ".smoke-profile", Guid.NewGuid().ToString("N"))
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KleverBrowser");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                Directory.CreateDirectory(Data);
                var core = Assembly.Load(Read("WebView2.Core.dll"));
                AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs request) {
                    return request.Name == core.FullName ? core : null;
                };
                Run(PrepareLoader());
            }
            catch (Exception ex) { Fail(ex); }
            return Result;
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static void Run(string loaderFolder)
        {
            Microsoft.Web.WebView2.Core.CoreWebView2Environment.SetLoaderDllFolderPath(loaderFolder);
            using (var app = new Browser()) Application.Run(app);
        }

        static byte[] Read(string name)
        {
            using (var input = Exe.GetManifestResourceStream(name))
            using (var data = new MemoryStream())
            {
                input.CopyTo(data);
                return data.ToArray();
            }
        }

        // Use the exact embedded x64 loader. Never search the current working
        // directory and never write DLLs beside an executable in Downloads.
        static string PrepareLoader()
        {
            byte[] binary = Read("WebView2Loader.dll");
            string version;
            using (var sha = SHA256.Create())
                version = BitConverter.ToString(sha.ComputeHash(binary)).Replace("-", "");
            var folder = Path.Combine(Data, "Runtime", version.Substring(0, 20));
            Directory.CreateDirectory(folder);
            var dll = Path.Combine(folder, "WebView2Loader.dll");
            if (!File.Exists(dll))
            {
                var temp = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".tmp");
                File.WriteAllBytes(temp, binary);
                try { File.Move(temp, dll); }
                catch (IOException) { if (!File.Exists(dll)) throw; }
                finally { if (File.Exists(temp)) File.Delete(temp); }
            }
            if (new FileInfo(dll).Length != binary.Length || !File.ReadAllBytes(dll).SequenceEqual(binary))
                throw new InvalidDataException("Проверка WebView2Loader.dll не пройдена.");
            foreach (var name in new[] { "WebView2.LICENSE.txt", "WebView2.NOTICE.txt" })
            {
                var path = Path.Combine(folder, name);
                if (!File.Exists(path)) File.WriteAllBytes(path, Read(name));
            }
            return folder;
        }

        internal static void Log(string text)
        {
            if (!Test && !Preview) return;
            try { File.AppendAllText(Path.Combine(Folder, "Klever.smoke.txt"), text + Environment.NewLine); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        internal static void Fail(Exception ex)
        {
            Result = 1;
            if (Test || Preview) { Log("FAIL " + ex); return; }
            MessageBox.Show("Не удалось запустить «Клевер». Проверьте наличие Microsoft Edge WebView2 Runtime и доступ к папке профиля.\n\n" + ex.Message,
                            "Клевер", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
