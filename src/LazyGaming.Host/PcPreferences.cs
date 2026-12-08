using System.Text.Json;

namespace LazyGaming;

public sealed record PcPreferences(string? DisplayPath = null, bool RestoreTvState = false,
    string ControllerSource = "auto", ControllerOptions? Controller = null, string? AudioDeviceId = null, bool Enabled = true,
    bool TvIntegrationEnabled = false, bool SetupCompleted = false, bool SamsungHintDismissed = false, bool? ConfirmBackOverride = null,
    bool DualSenseBluetoothFeatures = true, bool BlockSteamGuide = true,
    bool TvAutoInstall = false, string? TizenToolsPath = null, string? TvAddress = null, bool TvSetupResume = false,
    string? DisplayName = null, string? DisplayIdentity = null, uint? DisplayTechnology = null)
{
    public ControllerOptions Controls => Controller ?? new();
    public void Validate() {
        if (ControllerSource is not ("auto" or "dualsense" or "xinput" or "switch-pro") ||
            DisplayPath is { Length: > 512 } || AudioDeviceId is { Length: > 512 } || TizenToolsPath is { Length: > 512 } ||
            DisplayName is { Length: > 128 } || DisplayIdentity is { Length: > 64 } ||
            TvAddress != null && !System.Net.IPAddress.TryParse(TvAddress, out _))
            throw new InvalidOperationException("Configuração do PC inválida.");
        Controls.Validate();
    }
}

public sealed class PcPreferenceStore
{
    readonly string file;
    readonly object gate = new();
    PcPreferences current;
    public PcPreferences Current => Volatile.Read(ref current);
    public PcPreferenceStore(string directory) {
        file = Path.Combine(directory, "pc-settings.json");
        // Existing installations keep the previous exact restoration behavior.
        // Um arquivo de preferências (ou sua reserva) já indica instalação configurada: ilegível, nunca reabre o primeiro uso.
        bool existing = File.Exists(Path.Combine(directory, "display-profile.json")) || File.Exists(Path.Combine(directory, "pairing.json"))
            || File.Exists(file) || File.Exists(file + ".bak");
        current = Read(file) ?? Read(file + ".bak") ?? Salvage(file) ?? Salvage(file + ".bak") ?? new(RestoreTvState: existing, SetupCompleted: existing);
    }
    static void Log(string path, string code, Exception e) {
        // Só o nome do arquivo e o tipo da falha; nunca o conteúdo.
        try { RuntimeDiagnostics.Report("preferences", code, e, new { file = Path.GetFileName(path) }); } catch { }
    }
    static PcPreferences? Read(string path) {
        try {
            var text = File.ReadAllText(path);
            var p = JsonSerializer.Deserialize<PcPreferences>(text, LibraryJson.Options); p?.Validate();
            using var json = JsonDocument.Parse(text);
            // Upgrades of configured installations do not reopen first-run setup.
            return p != null && !json.RootElement.EnumerateObject().Any(v => v.Name.Equals("SetupCompleted",StringComparison.OrdinalIgnoreCase))
                ? p with { SetupCompleted = true } : p;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException or NotSupportedException or ArgumentException) {
            if (File.Exists(path)) Log(path, "read-failed", e);
            return null;
        }
    }
    // Último recurso com o arquivo legível mas inválido: preserva só o essencial (tela e restauração) e marca o uso inicial como feito.
    static PcPreferences? Salvage(string path) {
        try {
            if (!File.Exists(path)) return null;
            using var json = JsonDocument.Parse(File.ReadAllText(path));
            if (json.RootElement.ValueKind != JsonValueKind.Object) return null;
            string? Text(string name, int max) => json.RootElement.EnumerateObject().FirstOrDefault(v => v.Name.Equals(name, StringComparison.OrdinalIgnoreCase)) is { Value.ValueKind: JsonValueKind.String } v
                && v.Value.GetString() is { Length: > 0 } s && s.Length <= max ? s : null;
            bool Flag(string name, bool fallback) => json.RootElement.EnumerateObject().FirstOrDefault(v => v.Name.Equals(name, StringComparison.OrdinalIgnoreCase)) is { Value.ValueKind: JsonValueKind.True or JsonValueKind.False } v ? v.Value.GetBoolean() : fallback;
            var salvaged = new PcPreferences(DisplayPath: Text("DisplayPath", 512), RestoreTvState: Flag("RestoreTvState", true), SetupCompleted: true,
                Enabled: Flag("Enabled", true), DisplayName: Text("DisplayName", 128), DisplayIdentity: Text("DisplayIdentity", 64));
            salvaged.Validate(); return salvaged;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException or ArgumentException) { return null; }
    }
    public void Save(PcPreferences value) {
        lock (gate) SaveCore(value);
    }
    public void SetEnabled(bool enabled) { lock (gate) SaveCore(Current with { Enabled = enabled }); }
    void SaveCore(PcPreferences value) {
        value.Validate();
        using var held = new LibraryFileLock(file);
        LibraryJson.Write(file, value);
        Volatile.Write(ref current, value);
    }
}
