using System;
using Godot;

namespace Tactics.Game.Net;

/// <summary>
/// Polls the network every frame, even while a screen pauses the game, so a paused player never stalls the others.
/// Closing it (or leaving the tree) closes the connection.
/// </summary>
public partial class NetDriver : Node
{
    public Action Poll { get; init; } = () => { };
    public Action Shutdown { get; init; } = () => { };

    public override void _Ready() => ProcessMode = ProcessModeEnum.Always;

    public override void _Process(double delta) => Poll();

    public override void _ExitTree() => Shutdown();
}
