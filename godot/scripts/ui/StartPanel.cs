using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>The draft screen: pick a map, build your army and start, or go back to the title screen.</summary>
public partial class StartPanel : Control
{
    /// <summary>Raised with the human's card ids. The panel stays up; GameController hides it once the army is accepted.</summary>
    public event Action<IReadOnlyList<string>>? StartRequested;
    public event Action? BackPressed;

    public DraftPanel Draft { get; private set; } = null!;

    private MatchRules _rules = MatchRules.Default;
    private string? _lobbyMap;
    private string OfflineIntro => $"You against the computer. Pick a map and draft an army of up to {_rules.ArmyPoints} points.";

    /// <summary>The match's rules: the budget in the intro line, and the draft's checks.</summary>
    public void SetRules(MatchRules rules)
    {
        _rules = rules;
        Draft.SetRules(rules);
        SetLobbyMode(_lobbyMap);
    }
    private Label _intro = null!;
    private Label _hint = null!;
    /// <summary>Screens at least this tall show the intro and camera-help lines.</summary>
    private const float TallEnough = 820;

    /// <summary>Drafting for an online lobby on <paramref name="mapName"/>, or (null) for a match against the computer.</summary>
    public void SetLobbyMode(string? mapName)
    {
        _lobbyMap = mapName;
        _intro.Text = mapName is null ? OfflineIntro
            : _rules.DraftStyle == DraftStyle.OnePerMatch
                ? $"Take turns picking cards for {mapName}, up to {_rules.ArmyPoints} points: each card goes to one army. When everyone is done, you're back in the lobby."
                : $"Draft an army of up to {_rules.ArmyPoints} points for {mapName}. Done takes it back to the lobby.";
        Draft.SetLobbyMode(mapName is not null);
    }

    private void FitHelp() => _intro.Visible = _hint.Visible = GetViewportRect().Size.Y >= TallEnough;

    public override void _Ready()
    {
        var box = new VBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        box.AddThemeConstantOverride("separation", 6);
        // The heading, with Back at the right (balanced by an empty box of the same width at the left).
        var top = new HBoxContainer();
        var back = Ui.Button("Back", () => BackPressed?.Invoke());
        top.AddChild(new Control { CustomMinimumSize = back.CustomMinimumSize });
        var heading = Ui.Heading("Draft your army");
        heading.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        top.AddChild(heading);
        back.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        top.AddChild(back);
        box.AddChild(top);
        _intro = Ui.Label(OfflineIntro, 15);
        box.AddChild(_intro);
        _hint = Ui.Label("In a match, right-drag orbits the camera, middle-drag or WASD pans and the wheel zooms.", 13);
        box.AddChild(_hint);
        Draft = new DraftPanel();
        Draft.StartRequested += ids => StartRequested?.Invoke(ids);
        box.AddChild(Draft);
        // On a short screen the two lines of help give their room to the cards.
        Resized += FitHelp;
        Callable.From(FitHelp).CallDeferred();
        // Fills the screen, 24 pixels in from each edge, so the card row has room.
        MouseFilter = MouseFilterEnum.Ignore;
        var margin = new MarginContainer { MouseFilter = MouseFilterEnum.Ignore };
        foreach (var side in new[] { "left", "top", "right", "bottom" }) margin.AddThemeConstantOverride("margin_" + side, 24);
        margin.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        margin.AddChild(Ui.Panel(box));
        AddChild(margin);
    }
}
