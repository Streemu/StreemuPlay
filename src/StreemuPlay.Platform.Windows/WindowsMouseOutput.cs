using System.Runtime.InteropServices;

namespace StreemuPlay;

public sealed class WindowsMouseOutput(Action<int, int, int>? failed = null) : IMouseOutput
{
    long lastReport = long.MinValue;
    // Último erro do SendInput (GetLastError; 5 = acesso negado, comum com app elevado/UIPI) e quando ocorreu; 0 = sem falha.
    public int LastError { get; private set; }
    public long LastFailureTick { get; private set; }
    public string? Issue => LastError == 0 ? null : $"O Windows recusou a entrada do mouse (código {LastError}).";
    public void Send(MouseAction action)
    {
        Input[] inputs = action.Kind switch
        {
            "move" => [new() { Mouse = new() { X = action.X, Y = action.Y, Flags = 1 } }],
            "left-click" => [new() { Mouse = new() { Flags = 2 } }, new() { Mouse = new() { Flags = 4 } }],
            "left-down" => [new() { Mouse = new() { Flags = 2 } }],
            "left-up" => [new() { Mouse = new() { Flags = 4 } }],
            "right-click" => [new() { Mouse = new() { Flags = 8 } }, new() { Mouse = new() { Flags = 16 } }],
            _ => []
        };
        if (inputs.Length == 0) return;
        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf<Input>());
        if (sent == inputs.Length) { LastError = 0; return; }
        int error = Marshal.GetLastWin32Error(); long now = Environment.TickCount64;
        LastError = error == 0 ? -1 : error; LastFailureTick = now;
        // No máximo um aviso a cada 10 s: um movimento recusado repete a cada relatório do controle.
        if (lastReport == long.MinValue || now - lastReport >= 10_000) { lastReport = now; try { failed?.Invoke(LastError, (int)sent, inputs.Length); } catch { } }
    }
    [StructLayout(LayoutKind.Sequential)] struct MouseInput { public int X, Y; public uint Data, Flags, Time; public nuint Extra; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint Type; public MouseInput Mouse; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, Input[] inputs, int size);
}
