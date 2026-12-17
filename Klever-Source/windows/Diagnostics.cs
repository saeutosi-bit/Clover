using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Klever
{
    sealed partial class Browser
    {
        Timer watchdog;
        bool finished;

        void StartDiagnostics()
        {
            Bootstrap.Log("--- " + DateTime.UtcNow.ToString("u") + " ---");
            watchdog = new Timer { Interval = 40000 };
            watchdog.Tick += delegate { EndTest("Превышено время ожидания."); };
            watchdog.Start();
        }

        Task InstallMonitor()
        {
            return Ui.AddScriptToExecuteOnDocumentCreatedAsync(@"
                const reportKleverIssue = x => chrome.webview.postMessage(JSON.stringify({type:'diagnostic',message:String(x)}));
                addEventListener('error', e => reportKleverIssue(e.message || e.target.src || e.target.href),true);
                addEventListener('unhandledrejection', e => reportKleverIssue(e.reason));
                addEventListener('securitypolicyviolation', e => reportKleverIssue(e.violatedDirective + ' ' + e.blockedURI));
            ");
        }

        async Task TestShell()
        {
            try
            {
                await Task.Delay(1500);
                if (exiting) return;
                var info = await Ui.ExecuteScriptAsync("({title:document.title,w:innerWidth,h:innerHeight,dpr:devicePixelRatio,content:document.body.innerText.slice(0,200)})");
                Bootstrap.Log("Shell " + info);
                using (var stream = File.Create(Path.Combine(Bootstrap.Folder, "Klever.preview.png")))
                    await Ui.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                if (!Bootstrap.Test) { EndTest(null); return; }
                Send(new { type = "new", url = "https://example.com/" });
            }
            catch (Exception ex) { EndTest(ex.ToString()); }
        }

        async void CheckRemote(Tab tab, int code)
        {
            try
            {
                await Task.Delay(450);
                if (!Live(tab)) return;
                Bootstrap.Log("Remote " + code + " " + tab.Url + " " + tab.Title + " " + viewport.Bounds);
                if (code != 200 || tab.Title != "Example Domain") { EndTest("Проверьте ответ example.com."); return; }
                if (tab.Id != active || !viewport.Visible || viewport.Width < 100 || viewport.Height < 100)
                { EndTest("Нет видимой вкладки."); return; }
                if (tab.Page.Settings.IsWebMessageEnabled || tab.Page.Profile.ProfileName == Ui.Profile.ProfileName)
                { EndTest("Вкладка не изолирована."); return; }
                using (var stream = File.Create(Path.Combine(Bootstrap.Folder, "Klever.remote.png")))
                    await tab.Page.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                var address = await Ui.ExecuteScriptAsync("document.getElementById('address').value");
                if (address != json.Serialize("https://example.com/"))
                { EndTest("Адрес страницы не синхронизирован."); return; }
                await Ui.ExecuteScriptAsync("act('bookmark');act('settings');document.querySelector('[data-option=strict]').click()");
                await Task.Delay(300);
                if (viewport.Visible || tab.Page.Profile.PreferredTrackingPreventionLevel != CoreWebView2TrackingPreventionLevel.Strict)
                { EndTest("Настройки вкладки не применены."); return; }
                await Ui.ExecuteScriptAsync("act('dismiss');act('vertical');act('home');act('forward')");
                await Task.Delay(400);
                var restored = await Ui.ExecuteScriptAsync("saved() >= 0 && site() === 'https://example.com/' && pref.vertical");
                if (!viewport.Visible || active != tab.Id || restored != "true" || viewport.Left <= 180)
                { EndTest("Переход между вкладками или изменение размеров не выполнены."); return; }
                Bootstrap.Log("Verified address, bookmark, strict tracking, home/forward, layout");
                EndTest(null);
            }
            catch (Exception ex) { EndTest(ex.ToString()); }
        }

        void EndTest(string reason)
        {
            if (finished || exiting) return;
            finished = true;
            Bootstrap.Result = reason == null ? 0 : 1;
            Bootstrap.Log(reason == null ? "PASS" : "FAIL " + reason);
            BeginInvoke(new Action(Close));
        }
    }
}
