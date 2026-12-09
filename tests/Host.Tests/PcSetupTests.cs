using StreemuPlay;

static class PcSetupTests
{
    static void Check(bool value, string message) { if (!value) throw new Exception(message); }
    public static void Run() {
        string root = Path.Combine(Path.GetTempPath(), "sp-pc-setup-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        foreach (var ip in new[]{"10.1.2.3","172.16.1.2","172.31.255.1","192.168.1.2"}) Check(PrivateNetwork.IsLocal(System.Net.IPAddress.Parse(ip)),"LAN privada aceita");
        foreach (var ip in new[]{"127.0.0.1","172.32.1.2","8.8.8.8","169.254.1.2","::1"}) Check(!PrivateNetwork.IsLocal(System.Net.IPAddress.Parse(ip)),"não expor em rede pública/loopback IPv6");
        try {
            var store = new PcPreferenceStore(root);
            Check(!store.Current.RestoreTvState,"setup novo mantém tela de jogo disponível");
            Check(!store.Current.SetupCompleted,"primeira instalação solicita configuração básica");
            File.WriteAllText(Path.Combine(root,"display-profile.json"),"{}");
            Check(new PcPreferenceStore(root).Current.RestoreTvState,"setup existente mantém restauração anterior");
            Check(new PcPreferenceStore(root).Current.SetupCompleted,"instalação existente não repete primeiro uso");
            var saved = new PcPreferences("physical-monitor-7", false,"xinput",new(Sensitivity:1700),"audio-example");
            // A revisão sobe junto com a mudança (fase 4); o resto tem que voltar igual do disco.
            store.Save(saved); Check(new PcPreferenceStore(root).Current == saved with { Revision = store.Current.Revision } && store.Current.Revision > saved.Revision,"preferências persistem separadas da biblioteca");
            store.SetEnabled(false);
            Check(!new PcPreferenceStore(root).Current.Enabled && store.Current.DisplayPath == saved.DisplayPath,"pausa persiste sem apagar tela/controle");
            store.SetEnabled(true);
            File.WriteAllText(Path.Combine(root,"pc-settings.json"),"{");
            Check(new PcPreferenceStore(root).Current == saved with { Revision = new PcPreferenceStore(root).Current.Revision },"reserva recupera configuração corrompida");
            var monitor = new Displays.Screen("Monitor","one",10,true,true,1920,1080,144);
            var samsung = monitor with { Name="Tela",DevicePath=@"\\?\DISPLAY#SAM735C#instance" };
            Check(PcSetup.IsSamsung(samsung) && !PcSetup.IsSamsung(monitor),"marca por identidade do Windows sem afirmar Tizen");
            Check(PcSetup.SuggestSamsung([samsung],new(),false),"sugestão Samsung opcional");
            Check(!PcSetup.SuggestSamsung([samsung],new(SamsungHintDismissed:true),false) && !PcSetup.SuggestSamsung([samsung],new(),true),"dispensa/vínculo existente não incomodam");
            Check(PcSetup.Controller("dualsense",true,true) is { Touchpad:true, Microphone:true, Connected:true },"capacidades DualSense detectadas");
            Check(PcSetup.Controller("dualsense") is { Touchpad:false, Microphone:false, Connected:true },"básico não inventa capacidades");
            var defaults=PcSetup.Defaults(PcSetup.Controller("dualsense",true,true));defaults.Validate();
            Check(defaults.LauncherBinding is{Buttons:PadButtons.Microphone,Gesture:"double-tap"} && defaults.MouseBinding is{Buttons:PadButtons.Microphone,Gesture:"hold",HoldMs:1500},"DualSense defaults use microphone for menu/mouse");
            Check(PcSetup.Defaults(PcSetup.Controller("dualsense")).LauncherBinding.Buttons!=PadButtons.Microphone,"basic Bluetooth has a usable fallback");
            var micSaved=new PcPreferences(Controller:new(Launcher:new(PadButtons.Microphone,"double-tap"),Mouse:new(PadButtons.Microphone,"hold",1500)));
            var basicEffective=PcSetup.Effective(micSaved,PcSetup.Controller("dualsense"));
            Check(basicEffective.LauncherBinding.Buttons==(PadButtons.Select|PadButtons.Start) && basicEffective.MouseBinding.Buttons==(PadButtons.LeftStick|PadButtons.RightStick),"unavailable mic gets working runtime fallbacks");
            Check(micSaved.Controls.LauncherBinding.Buttons==PadButtons.Microphone && PcSetup.Effective(micSaved,PcSetup.Controller("dualsense",true,true)).LauncherBinding.Buttons==PadButtons.Microphone,"fallback never erases saved mic shortcut and full reports restore it");
            Check(PcSetup.Effective(new(Controller:new(Launcher:new(PadButtons.Microphone,"double-tap"))),PcSetup.Controller("dualsense",true,true)).MouseBinding is{Buttons:PadButtons.Microphone,HoldMs:1500},"unspecified mouse binding follows detected DualSense defaults");
            Check(PcSetup.Effective(new(),PcSetup.Controller("switch-pro")).SwapConfirmBack && PcSetup.Effective(new(ControllerSource:"switch-pro"),PcSetup.Controller(null)).SwapConfirmBack,"Nintendo detected or selected uses A confirm automatically");
            Check(!PcSetup.Effective(new(Controller:new(SwapConfirmBack:true)),PcSetup.Controller("dualsense",true,true)).SwapConfirmBack,"non-Nintendo default confirms with lower button");
            Check(!PcSetup.Effective(new(ConfirmBackOverride:false),PcSetup.Controller("switch-pro")).SwapConfirmBack,"advanced override is explicit");
            Check(DesktopReopen.Command(@"C:\Apps\StreemuPlay\StreemuPlay.Host.exe")=="\"C:\\Apps\\StreemuPlay\\StreemuPlay.Host.exe\" --open-hub","reopen protocol never passes URI input or arbitrary commands");
            var configured = PcSetup.Complete(new(),new("one","auto","keep"),[monitor],[]);
            Check(configured.SetupCompleted && configured.Controls.LegacyMicrophone,"configuração habilita recursos automáticos e grava destino");
            var shortcut = new ShortcutBinding(PadButtons.Select,"double-tap");
            Check(PcSetup.Complete(new(),new("one",Launcher:shortcut),[monitor],[]).Controls.Launcher == shortcut,"primeiro uso grava o atalho escolhido");
            // DualSense com microfone: escolher só o botão do microfone mantém "segurar", que já era o gesto do mouse.
            var micPad=PcSetup.Controller("dualsense",true,true);
            var stored=new PcPreferences(Controller:new(Launcher:new(PadButtons.Select|PadButtons.Start)));
            var offered=PcSetup.Effective(stored,micPad);
            foreach(var gesture in new[]{"hold","double-tap"}) foreach(var mouseGesture in new[]{"hold","double-tap"}) {
                var picked=new ShortcutBinding(PadButtons.Microphone,gesture);
                var done=PcSetup.Complete(stored,new("one",Controller:offered with{Launcher=picked,Mouse=new(PadButtons.Microphone,mouseGesture,1500)}),[monitor],[]);
                Check(done.SetupCompleted && done.Controls.Launcher==picked && done.Controls.MouseBinding.Buttons==PadButtons.Microphone && done.Controls.MouseBinding.Gesture!=gesture,"primeiro uso conclui com o atalho escolhido e o mouse no outro gesto");
            }
            Check(PcSetup.Complete(new(),new("one",Launcher:new(PadButtons.LeftStick|PadButtons.RightStick)),[monitor],[]).Controls.MouseBinding.Gesture=="double-tap","atalho igual ao padrão do mouse sem microfone também conclui");
            var filled=PcSetup.Effective(new(Controller:new(Launcher:new(PadButtons.Microphone))),micPad);filled.Validate();
            Check(filled.LauncherBinding is{Buttons:PadButtons.Microphone,Gesture:"hold"} && filled.MouseBinding.Gesture=="double-tap","padrão do mouse nunca repete o launcher salvo");
            var mouseChosen=new ShortcutBinding(PadButtons.Select|PadButtons.Start);
            var basic=PcSetup.Effective(new(Controller:new(Launcher:new(PadButtons.Microphone,"double-tap"),Mouse:mouseChosen)),PcSetup.Controller("dualsense"));basic.Validate();
            Check(basic.Mouse==mouseChosen && basic.LauncherBinding.Gesture=="double-tap","substituto do launcher não muda o atalho de mouse escolhido");
            bool strict=false;try{new ControllerOptions(Launcher:mouseChosen,Mouse:mouseChosen).Validate();}catch(InvalidOperationException){strict=true;}
            Check(strict,"ajustes avançados continuam recusando atalhos iguais");
            bool refused=false;try{PcSetup.Complete(new(),new("missing"),[monitor],[]);}catch(InvalidOperationException){refused=true;}
            Check(refused,"primeiro uso recusa destino inválido");
            File.WriteAllText(Path.Combine(root,"pc-settings.json"),"{\"ControllerSource\":\"xinput\"}");
            Check(new PcPreferenceStore(root).Current.SetupCompleted,"migração0.18 mantém configuração existente");
            Check(Displays.SelectTarget([monitor]) == monitor && Presentation.Cable([monitor]).Available == true,"monitor único sem HDMI funciona");
            var screens = Enumerable.Range(0,8).Select(i=>monitor with{DevicePath="screen-"+i}).ToArray();
            Check(Displays.SelectTarget(screens) == null,"não adivinhar destino entre N monitores");
            Check(Displays.SelectTarget(screens,"screen-6") == screens[6],"qualquer monitor assume papel de TV");
            Check(Displays.SelectTarget(screens,"missing") == null,"não substituir tela escolhida silenciosamente");
            Check(Presentation.Cable(screens,"screen-6").Available == true,"Cabo aceita monitor escolhido sem HDMI");
            Check(Displays.SelectTarget([monitor,monitor with{DevicePath="hdmi",Technology=5}])!.DevicePath == "hdmi","único HDMI automático");
            Check(Displays.SelectTarget([monitor with{Available=false}]) == null,"desconectada nunca é destino");
            DisplayIdentityChecks(root);
        } finally { Directory.Delete(root,true); }
        Console.WriteLine("PASS: 1–N telas, destino físico de qualquer tipo, ambiguidade, defaults/migração e reserva de configuração PC.");
    }
    static void DisplayIdentityChecks(string root) {
        const string oldTv = @"\\?\DISPLAY#SAM735C#5&old&0&UID1#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}";
        const string newTv = @"\\?\DISPLAY#SAM735C#5&new&0&UID9#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}";
        var tv = new Displays.Screen("SAMSUNG", newTv, 5, true, false, 3840, 2160, 60);
        var pc = new Displays.Screen("DELL", @"\\?\DISPLAY#DEL4321#5&a#{e6f07b5f}", 10, true, true, 1920, 1080, 144);
        var pc2 = pc with { DevicePath = @"\\?\DISPLAY#AOC2402#5&b#{e6f07b5f}", Name = "AOC" };
        Check(Displays.HardwareId(oldTv) == "SAM735C" && new Displays.Screen("x", newTv, 5, true, true, 1, 1, 1).Identity == "SAM735C" && Displays.HardwareId("hdmi") == null, "identidade estável sai do caminho do Windows");
        // DisplayPath obsoleto com uma só tela: segue sozinho para a única tela e pede para regravar o caminho.
        var single = Displays.Resolve([tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: oldTv)));
        Check(single.Screen == tv && single.Healed && Presentation.Cable([tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: oldTv))).Available == true, "caminho obsoleto com 1 tela usa a tela");
        Check(Displays.Resolve([pc], Displays.SavedTarget.From(new PcPreferences(DisplayPath: @"\\?\DISPLAY#DEL4321#5&gone#{x}"))).Screen == pc, "monitor único também assume o papel quando o caminho mudou");
        // Mesma identidade, caminho novo, várias telas.
        var healed = Displays.Resolve([pc, tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: oldTv)));
        Check(healed.Screen == tv && healed.Healed && healed.Status == "healed", "mesma identidade com caminho novo reencontra a TV entre várias telas");
        Check(Displays.Resolve([pc, tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: newTv))) is { Screen: { } exact, Healed: false } && exact == tv, "caminho exato vence");
        // TV desligada com monitor do PC conectado: nunca troca de tela por conta própria.
        var saved = new Displays.SavedTarget(oldTv, "SAM735C", 5, "SAMSUNG"); var legacy = Displays.SavedTarget.From(new PcPreferences(DisplayPath: oldTv));
        var off = Displays.Resolve([pc, tv with { Available = false }], saved);
        Check(off.Screen == null && off.Status == "off" && off.Note!.Contains("TV"), "TV desligada não vira monitor do PC");
        Check(Displays.Resolve([pc], saved).Screen == null && Displays.Resolve([pc], legacy).Screen == null, "TV salva (inclusive de preferência antiga) não é trocada pelo único monitor do PC");
        var hdmiMonitor = pc with { Technology = 5 };
        var hdmiResult = Displays.Resolve([hdmiMonitor], saved);
        Check(hdmiResult is { Screen: null, Status: "off", Healed: false } && Displays.Resolve([hdmiMonitor], legacy).Screen == null,
            "HDMI não prova que é a TV: monitor HDMI do PC nunca substitui a TV salva e nada é regravado");
        Check(Displays.Resolve([hdmiMonitor], new Displays.SavedTarget(@"\?\DISPLAY#GSM59A4#5&x#{y}", "GSM59A4", 5, "LG TV")).Screen == null, "TV salva sem prefixo SAM também exige a mesma identidade");
        Check(Displays.Resolve([hdmiMonitor with { DevicePath = newTv, Name = "SAMSUNG" }], saved).Screen != null, "mesma identidade (caminho novo) segue valendo");
        Check(Displays.Resolve([pc, pc2], legacy) is { Screen: null, Status: "ambiguous" }, "várias telas sem casar a salva pedem escolha");
        Check(Displays.Resolve([tv, tv with { DevicePath = newTv.Replace("UID9", "UID8") }], saved) is { Screen: null, Status: "ambiguous" }, "dois monitores do mesmo modelo são ambíguos");
        Check(Displays.Resolve([tv, tv with { DevicePath = newTv.Replace("UID9", "UID8"), Technology = 10 }], saved).Screen == tv, "tecnologia salva desempata modelos iguais");
        // Preferência antiga (só o caminho, sem identidade/tecnologia gravadas): uma única tela de OUTRA identidade nunca cura nem regrava.
        const string lgPath = @"\?\DISPLAY#GSM59A4#5&x#{y}";
        var lgOnly = Displays.SavedTarget.From(new PcPreferences(DisplayPath: lgPath));
        Check(lgOnly.Technology == null && lgOnly.Identity == "GSM59A4", "preferência antiga só tem o caminho");
        var hdmiOther = Displays.Resolve([hdmiMonitor], lgOnly);
        Check(hdmiOther is { Screen: null, Status: "off", Healed: false }, "TV não Samsung salva (antiga) não é trocada pela única tela de outra identidade");
        var monitorSaved = Displays.Resolve([tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: pc.DevicePath)));
        Check(monitorSaved is { Screen: null, Status: "off", Healed: false } && Presentation.Cable([tv], Displays.SavedTarget.From(new PcPreferences(DisplayPath: pc.DevicePath))).Available == null,
            "monitor salvo, só a TV conectada: off recuperável (null + nota), sem regravar");
        Check(Displays.Resolve([tv], new Displays.SavedTarget(null)) is { Screen: { } auto, Healed: false } && auto == tv, "sem preferência salva a tela única continua automática");
        Check(Displays.Resolve([pc], new Displays.SavedTarget(@"\?\DISPLAY#DEL4321#5&gone#{x}", "DEL4321", 10, "DELL")).Healed, "mesma identidade cura");
        // Cabo: false só sem nenhuma tela; casos recuperáveis são null com nota.
        Check(Presentation.Cable([], saved).Available == false && Presentation.Cable([tv with { Available = false }], saved).Available == false, "sem tela nenhuma Cabo é indisponível");
        var offCable = Presentation.Cable([pc, tv with { Available = false }], saved);
        Check(offCable.Available == null && !string.IsNullOrEmpty(offCable.Note) && offCable.Reason == "off", "TV desligada com outro monitor é recuperável (null + nota), não false");
        Check(Presentation.Cable([pc, pc2], new Displays.SavedTarget(null)).Available == null, "destino não escolhido e ambíguo é recuperável");
        // Preferências: identidade persiste, arquivo antigo migra e arquivo ilegível nunca reabre o primeiro uso.
        var next = PcSetup.WithDisplay(new PcPreferences(DisplayPath: newTv), new PcPreferences(), [pc, tv]);
        Check(next is { DisplayName: "SAMSUNG", DisplayIdentity: "SAM735C", DisplayTechnology: 5 } && Displays.SavedTarget.From(next).IsTv, "escolha grava nome, identidade e tecnologia");
        Check(PcSetup.WithDisplay(next with { DisplayPath = null }, next, [pc, tv]) is { DisplayIdentity: null, DisplayName: null }, "automático limpa a identidade");
        // O endpoint pc-settings nunca aceita nome/identidade/tecnologia vindos do corpo: só o host os grava, junto do caminho.
        var merged = PcPreferenceMerge.Apply(next, "{\"displayPath\":\"" + oldTv.Replace("\\", "\\\\") + "\",\"displayName\":\"falso\",\"displayIdentity\":\"FAKE000\",\"displayTechnology\":99}");
        Check(merged.DisplayName == "SAMSUNG" && merged.DisplayIdentity == "SAM735C" && merged.DisplayTechnology == 5, "identidade da tela não vem do corpo do pc-settings");
        var dir = Path.Combine(root, "migracao"); Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "pc-settings.json"), "{\"DisplayPath\":\"" + oldTv.Replace("\\", "\\\\") + "\",\"SetupCompleted\":true}");
        var migrated = new PcPreferenceStore(dir).Current;
        Check(migrated.SetupCompleted && migrated.DisplayPath == oldTv && migrated.DisplayIdentity == null && Displays.SavedTarget.From(migrated).Identity == "SAM735C", "pc-settings antigo migra e a identidade sai do caminho salvo");
        var broken = Path.Combine(root, "quebrado"); Directory.CreateDirectory(broken);
        File.WriteAllText(Path.Combine(broken, "pc-settings.json"), "{\"DisplayPath\":\"keep-me\",\"ControllerSource\":\"inexistente\",\"RestoreTvState\":false}");
        var salvaged = new PcPreferenceStore(broken).Current;
        Check(salvaged.SetupCompleted && salvaged.DisplayPath == "keep-me" && !salvaged.RestoreTvState, "valor inválido não apaga tela salva nem reabre o primeiro uso");
        var garbage = Path.Combine(root, "lixo"); Directory.CreateDirectory(garbage);
        File.WriteAllText(Path.Combine(garbage, "pc-settings.json"), "\0\0{");
        Check(new PcPreferenceStore(garbage).Current.SetupCompleted, "arquivo ilegível sem reserva mantém o uso inicial concluído");
        var backup = Path.Combine(root, "reserva"); Directory.CreateDirectory(backup);
        var good = new PcPreferences(DisplayPath: oldTv, SetupCompleted: true, DisplayIdentity: "SAM735C");
        new PcPreferenceStore(backup).Save(good); new PcPreferenceStore(backup).Save(good with { RestoreTvState = true });
        File.WriteAllText(Path.Combine(backup, "pc-settings.json"), "{");
        Check(new PcPreferenceStore(backup).Current.DisplayPath == oldTv && new PcPreferenceStore(backup).Current.SetupCompleted, ".bak preserva tela e uso inicial");
        // Painel do launcher fora da captura/restauração de janelas.
        Check(DesktopWindows.IsExcluded(42, [7, 42]) && !DesktopWindows.IsExcluded(41, [7, 42]) && !DesktopWindows.IsExcluded(0, [0]), "janela excluída (painel) não entra no Capture/Restore");
    }
}