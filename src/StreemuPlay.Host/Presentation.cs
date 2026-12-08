namespace StreemuPlay;

// Consulta sob demanda: jamais muda displays para descobrir disponibilidade.
// Available: true pronto; false só sem nenhuma tela conectada; null recuperável (escolher/ligar a tela). Reason: ok|healed|unset|none|off|ambiguous|error.
public sealed record CableAvailability(bool? Available, bool Active, string? Note, string? Reason = null);
public static class Presentation
{
    public static CableAvailability Cable(IEnumerable<Displays.Screen> screens, string? selected = null) => Cable(screens, new Displays.SavedTarget(selected));
    public static CableAvailability Cable(IEnumerable<Displays.Screen> screens, Displays.SavedTarget saved)
    {
        var result = Displays.Resolve(screens, saved);
        if (result.Screen != null) return new(true, result.Screen.Active, null, result.Status);
        return new(result.Status == "none" ? false : null, false, result.Note ?? "Escolha a tela de jogo na Central do PC e confira a conexão.", result.Status);
    }
    public static CableAvailability InspectCable()
    {
        try {
            var screens = Displays.List();
            Displays.ResolveSaved(screens); // regrava o caminho quando a mesma tela voltou com outro
            return Cable(screens, Displays.SavedTarget.From(Displays.Preferences()));
        }
        catch { return new(null, false, "Não foi possível conferir o HDMI. Confira o cabo e tente novamente.", "error"); }
    }
    public static void Validate(string mode, bool streamReady = false)
    {
        if (mode == "stream") {
            if (!streamReady) throw new InvalidOperationException("Stream ainda não está configurado. Sunshine e Moonlight precisam ser preparados e pareados.");
            return;
        }
        if (mode != "cable") throw new InvalidOperationException("Escolha Cabo ou Stream.");
    }
}
