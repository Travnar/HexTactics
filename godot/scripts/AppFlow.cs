using System;
using Godot;
using Tactics.Game.UI;

namespace Tactics.Game;

/// <summary>The top-level screens. MatchSetup is the Match settings screen before the draft against the computer. Paused is a match with the pause menu over it. Online is the Play online screen (host or join), Lobby the lobby before an online match.</summary>
public enum Screen { Title, Draft, Match, Paused, Result, MapBuilder, Online, Lobby, MatchSetup }

/// <summary>
/// Owns which screen is up, and is the only code that shows or hides the top-level panels (title, draft, match HUD,
/// pause menu, result, map builder, and the Settings and How to play panels over the title or pause menu). Pausing sets
/// <see cref="SceneTree.Paused"/>, which freezes the match, its playback and its timers; this node and the menu layer
/// keep running. Online the pause menu freezes nothing, since the match goes on for the others. Esc backs out one step at a time. Choices that change the game (Restart, Rematch, Main menu) are
/// raised as events for GameController.
/// </summary>
public partial class AppFlow : Node
{
    public Hud Hud { get; init; } = null!;

    public Screen Current { get; private set; } = Screen.Title;

    /// <summary>Raised after every <see cref="Show"/>.</summary>
    public event Action<Screen>? Changed;
    /// <summary>Restart match (pause menu) or Rematch (result screen): the same armies with a new seed.</summary>
    public event Action? RestartRequested;
    /// <summary>Main menu, from the pause menu or the result screen.</summary>
    public event Action? MainMenuRequested;
    /// <summary>Online: Leave match, from the menu (confirmed) or a client's result screen.</summary>
    public event Action? LeaveMatchRequested;
    /// <summary>Online, the host's result screen: everyone back to the lobby.</summary>
    public event Action? BackToLobbyRequested;

    /// <summary>Whether an online match is up: then the pause menu doesn't pause the game, which goes on for the others.</summary>
    public Func<bool> Online { get; set; } = () => false;

    /// <summary>Esc during a match, before it pauses: returns true if it backed out of something (an attack preview, a pinned move).</summary>
    public Func<bool> MatchEscape { get; set; } = () => false;
    /// <summary>Esc in the map builder: closes its open prompt, or asks to leave (the builder decides; see MapBuilder.Escape).</summary>
    public Action BuilderEscape { get; set; } = () => { };
    /// <summary>Where Back (and Esc) on the draft screen goes: the title screen, or the lobby when drafting for an online match.</summary>
    public Screen DraftBackTo { get; set; } = Screen.MatchSetup;

    /// <summary>Dev option --pause-at-frame: opens the pause menu at this frame, counted from app start, if a match is up then (0 = never).</summary>
    public int PauseAtFrame { get; init; }
    /// <summary>Dev option --restart-at-frame: chooses Restart match at this frame, counted from app start, once a match is up (0 = never).</summary>
    public int RestartAtFrame { get; init; }

    private Control? _overlay; // Settings or How to play, over the title screen or the pause menu
    private int _frame;
    private bool _pausedByDev, _restartedByDev;

    public override void _Ready()
    {
        ProcessMode = ProcessModeEnum.Always;

        Hud.Title.PlayPressed += () =>
        {
            Hud.MatchSetup.Open(Tactics.Rules.MatchRules.Default); // settings aren't kept between matches
            Show(Screen.MatchSetup);
        };
        Hud.MatchSetup.BackPressed += () => Show(Screen.Title);
        Hud.Title.PlayOnlinePressed += () => Show(Screen.Online);
        Hud.Title.MapBuilderPressed += () => Show(Screen.MapBuilder);
        Hud.Title.HowToPlayPressed += () => OpenOverlay(Hud.HowToPlay);
        Hud.Title.SettingsPressed += () => OpenOverlay(Hud.SettingsPanel);
        Hud.Title.QuitPressed += Quit;

        Hud.Start.BackPressed += () => Show(DraftBackTo);

        Hud.Pause.ResumePressed += () => Show(Screen.Match);
        Hud.Pause.RestartPressed += () => RestartRequested?.Invoke();
        Hud.Pause.SettingsPressed += () => OpenOverlay(Hud.SettingsPanel);
        Hud.Pause.MainMenuPressed += () => MainMenuRequested?.Invoke();
        Hud.Pause.QuitPressed += Quit;
        Hud.Pause.HowToPlayPressed += () => OpenOverlay(Hud.HowToPlay);
        Hud.Pause.LeaveMatchPressed += () => LeaveMatchRequested?.Invoke();

        Hud.GameOver.Rematch += () => RestartRequested?.Invoke();
        Hud.GameOver.MainMenu += () => MainMenuRequested?.Invoke();
        Hud.GameOver.BackToLobby += () => BackToLobbyRequested?.Invoke();
        Hud.GameOver.LeaveMatch += () => LeaveMatchRequested?.Invoke();

        Hud.SettingsPanel.Closed += CloseOverlay;
        Hud.HowToPlay.Closed += CloseOverlay;
        Apply();
    }

    public void Show(Screen screen)
    {
        _overlay = null;
        Current = screen;
        Apply();
        Changed?.Invoke(screen);
    }

    /// <summary>Opens Settings or How to play over the current menu.</summary>
    public void OpenOverlay(Control panel)
    {
        _overlay = panel;
        Apply();
    }

    public void CloseOverlay()
    {
        _overlay = null;
        Apply();
    }

    private void Apply()
    {
        // The match HUD (status, log, End activation) belongs to a match; the draft screen and title show none of it.
        Hud.MatchLayer.Visible = Current is Screen.Match or Screen.Paused or Screen.Result;
        Hud.Title.Visible = Current == Screen.Title && _overlay is null;
        Hud.Start.Visible = Current == Screen.Draft;
        Hud.MatchSetup.Visible = Current == Screen.MatchSetup;
        Hud.Builder.Visible = Current == Screen.MapBuilder;
        Hud.Online.Visible = Current == Screen.Online;
        Hud.Lobby.Visible = Current == Screen.Lobby;
        Hud.Pause.Visible = Current == Screen.Paused && _overlay is null;
        Hud.GameOver.Visible = Current == Screen.Result;
        Hud.SettingsPanel.Visible = _overlay == Hud.SettingsPanel;
        Hud.HowToPlay.Visible = _overlay == Hud.HowToPlay;
        GetTree().Paused = Current == Screen.Paused && !Online();
    }

    public override void _Input(InputEvent e)
    {
        if (e is not InputEventKey { Pressed: true, Echo: false, Keycode: Key.Escape }) return;
        GetViewport().SetInputAsHandled();
        if (_overlay == Hud.SettingsPanel) { Hud.SettingsPanel.Close(); return; }
        if (_overlay is not null) { CloseOverlay(); return; }
        switch (Current)
        {
            case Screen.Match:
                if (!MatchEscape()) Show(Screen.Paused);
                break;
            case Screen.Paused:
                Show(Screen.Match);
                break;
            case Screen.Draft:
                Show(DraftBackTo);
                break;
            case Screen.MatchSetup:
                Show(Screen.Title);
                break;
            case Screen.Online:
                Hud.Online.Back();
                break;
            case Screen.Lobby:
                Hud.Lobby.Leave();
                break;
            case Screen.MapBuilder:
                BuilderEscape();
                break;
        }
    }

    public override void _Process(double delta)
    {
        _frame++;
        bool inMatch = Current is Screen.Match or Screen.Paused;
        if (PauseAtFrame > 0 && !_pausedByDev && _frame >= PauseAtFrame && Current == Screen.Match)
        {
            _pausedByDev = true;
            Show(Screen.Paused);
        }
        if (RestartAtFrame > 0 && !_restartedByDev && _frame >= RestartAtFrame && inMatch)
        {
            _restartedByDev = true;
            GD.Print($"Restart match at frame {_frame} (--restart-at-frame)");
            RestartRequested?.Invoke();
        }
    }

    public override void _Notification(int what)
    {
        if (what == NotificationWMCloseRequest) Settings.Save(); // closing the window keeps the settings too
    }

    private void Quit()
    {
        Settings.Save();
        GetTree().Quit();
    }
}
