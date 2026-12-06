using System;
using System.Collections.Generic;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// A little 3D table, drawn in its own world inside the HUD, where <see cref="Die3D"/>s are thrown. The rules have already
/// rolled every result; a throw only animates each die tumbling in from one side, bouncing and coming to rest with the
/// rolled face up. Dice can also be <see cref="Hold">held</see> before a throw, shaking in the hand. Seen from above at an
/// angle, through an orthographic camera, so a stage x and z map straight to the screen.
/// </summary>
public partial class DiceStage : SubViewportContainer
{
    /// <summary>Clicked while dice are held: the player throws them.</summary>
    public event Action? Clicked;

    /// <summary>How many dice of each kind came to rest in this run, and how many of those showed the wrong face (match-script checks).</summary>
    public static readonly Dictionary<DieKind, (int Thrown, int Wrong)> Tally = new() { [DieKind.D6] = (0, 0), [DieKind.D20] = (0, 0) };

    /// <summary>The stage's width and depth in world units; a d6 is 1 wide.</summary>
    public float WorldWidth { get; }
    public float WorldDepth { get; }

    private readonly SubViewport _viewport;
    private readonly Node3D _root;
    private readonly List<Flight> _flights = new();
    private readonly List<(Die3D Die, Vector3 At, float Phase)> _held = new();
    private readonly List<Die3D> _owned = new(); // every die on the stage, thrown or not, so Clear frees them all
    private float _clock;

    private const float Elevation = 70; // the camera's angle down from the horizontal, in degrees

    private sealed class Flight
    {
        public required Die3D Die;
        public required int Face;
        public required Vector3 From, To;
        public required Basis Rest;
        public required Vector3 SpinAxis;
        public required float Turns, Delay, Duration;
        public float Elapsed;
        public bool Bounced, Landed;
        public Action? OnLanded;
    }

    public DiceStage(Vector2 pixels, float worldDepth, Color felt)
    {
        CustomMinimumSize = pixels;
        Stretch = true;
        MouseFilter = MouseFilterEnum.Ignore;
        WorldDepth = worldDepth;
        float viewHeight = worldDepth * Mathf.Sin(Mathf.DegToRad(Elevation));
        WorldWidth = viewHeight * pixels.X / pixels.Y;

        _viewport = new SubViewport
        {
            OwnWorld3D = true,
            TransparentBg = false,
            Msaa3D = Viewport.Msaa.Msaa4X,
            Size = new Vector2I((int)pixels.X, (int)pixels.Y),
        };
        AddChild(_viewport);
        _root = new Node3D();
        _viewport.AddChild(_root);

        var camera = new Camera3D
        {
            Projection = Camera3D.ProjectionType.Orthogonal,
            Size = viewHeight,
            KeepAspect = Camera3D.KeepAspectEnum.Height,
            Near = 0.1f,
            Far = 60,
        };
        _root.AddChild(camera);
        float e = Mathf.DegToRad(Elevation);
        camera.Position = new Vector3(0, 20 * Mathf.Sin(e), 20 * Mathf.Cos(e));
        camera.LookAtFromPosition(camera.Position, Vector3.Zero, Vector3.Up);

        var sun = new DirectionalLight3D { ShadowEnabled = true, LightEnergy = 1.15f, LightColor = new Color("fff1dc") };
        _root.AddChild(sun);
        sun.LookAtFromPosition(new Vector3(-3, 8, 4), Vector3.Zero, Vector3.Up);

        var env = new Godot.Environment
        {
            BackgroundMode = Godot.Environment.BGMode.Color,
            BackgroundColor = felt,
            AmbientLightSource = Godot.Environment.AmbientSource.Color,
            AmbientLightColor = new Color("8a8090"),
            AmbientLightEnergy = 0.75f,
        };
        _root.AddChild(new WorldEnvironment { Environment = env });

        _root.AddChild(new MeshInstance3D
        {
            Mesh = new PlaneMesh { Size = new Vector2(80, 80) },
            MaterialOverride = new StandardMaterial3D { AlbedoColor = felt, Roughness = 1 },
        });
    }

    /// <summary>Takes every die off the stage and stops any throw.</summary>
    public void Clear()
    {
        foreach (var die in _owned) die.QueueFree();
        _owned.Clear();
        _flights.Clear();
        _held.Clear();
        MouseFilter = MouseFilterEnum.Ignore;
    }

    /// <summary>Puts <paramref name="die"/> on the stage out of sight, to be held or thrown later; <see cref="Clear"/> frees it.</summary>
    public Die3D Add(Die3D die)
    {
        if (die.GetParent() is null)
        {
            die.Visible = false;
            _root.AddChild(die);
            _owned.Add(die);
        }
        return die;
    }

    /// <summary>Puts <paramref name="die"/> in the hand at <paramref name="at"/>, hovering and shaking until it is thrown. Clicks now throw.</summary>
    public void Hold(Die3D die, Vector3 at)
    {
        Add(die).Visible = true;
        die.Position = at;
        _held.Add((die, at, (float)GD.RandRange(0, Mathf.Tau)));
        MouseFilter = MouseFilterEnum.Stop;
        MouseDefaultCursorShape = CursorShape.PointingHand;
    }

    /// <summary>
    /// Throws <paramref name="die"/> from <paramref name="from"/> (or from the hand, if it is held) to rest at
    /// <paramref name="to"/> with face <paramref name="face"/> up, starting after <paramref name="delay"/> seconds.
    /// <paramref name="landed"/> runs once it is still.
    /// </summary>
    public void Throw(Die3D die, int face, Vector3 from, Vector3 to, float delay, Action? landed)
    {
        int heldAt = _held.FindIndex(h => h.Die == die);
        if (heldAt >= 0) { from = die.Position; _held.RemoveAt(heldAt); }
        Add(die).Visible = true;
        if (_held.Count == 0) MouseFilter = MouseFilterEnum.Ignore;

        var travel = to - from;
        travel.Y = 0;
        var spin = travel.LengthSquared() > 0.001f ? Vector3.Up.Cross(travel.Normalized()) : Vector3.Right;
        var flight = new Flight
        {
            Die = die,
            Face = face,
            From = from,
            To = to,
            Rest = die.Resting(face, (float)GD.RandRange(-0.35, 0.35)),
            SpinAxis = spin.Rotated(Vector3.Up, (float)GD.RandRange(-0.5, 0.5)).Normalized(),
            Turns = (float)GD.RandRange(1.6, 2.6),
            Delay = delay,
            Duration = Pacing.Scaled((float)GD.RandRange(0.85, 1.05)),
            OnLanded = landed,
        };
        _flights.Add(flight);
        Pose(flight, 0);
    }

    public override void _GuiInput(InputEvent e)
    {
        if (_held.Count == 0) return;
        if (e is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left })
        {
            AcceptEvent();
            Clicked?.Invoke();
        }
    }

    public override void _Process(double delta)
    {
        float dt = (float)delta;
        _clock += dt;
        foreach (var (die, at, phase) in _held)
        {
            // Shaking in a closed hand: a quick jiggle and a slow turn.
            float t = _clock * 9 + phase;
            die.Position = at + new Vector3(Mathf.Sin(t) * 0.06f, Mathf.Abs(Mathf.Sin(t * 1.3f)) * 0.12f, Mathf.Cos(t * 0.8f) * 0.05f);
            die.Basis = (new Basis(new Vector3(1, 0.6f, 0.3f).Normalized(), _clock * 2.2f + phase) * new Basis(Vector3.Up, Mathf.Sin(t) * 0.4f)).Scaled(Vector3.One * die.Size);
        }
        for (int i = _flights.Count - 1; i >= 0; i--)
        {
            var f = _flights[i];
            if (f.Landed) continue;
            f.Elapsed += dt;
            float p = Mathf.Clamp((f.Elapsed - f.Delay) / f.Duration, 0, 1);
            if (f.Elapsed < f.Delay) continue;
            if (!f.Bounced && p >= FirstBounce) { f.Bounced = true; SoundBank.Play(Sfx.Dice); }
            Pose(f, p);
            if (p >= 1) Land(f);
        }
    }

    private const float FirstBounce = 0.42f;

    // Where a die is, a fraction p of the way through its throw: it drops in, bounces twice smaller, and its spin dies away.
    private static void Pose(Flight f, float p)
    {
        float glide = 1 - Mathf.Pow(1 - p, 2.2f);
        var at = f.From.Lerp(f.To, glide);
        at.Y = f.To.Y + Height(p, f.From.Y - f.To.Y);
        f.Die.Position = at;
        float angle = f.Turns * Mathf.Tau * (1 - p) * (1 - p);
        f.Die.Basis = (new Basis(f.SpinAxis, angle) * f.Rest).Scaled(Vector3.One * f.Die.Size);
    }

    private static float Height(float p, float drop)
    {
        if (p < FirstBounce) { float q = p / FirstBounce; return drop * (1 - q * q); }
        if (p < 0.76f) { float q = (p - FirstBounce) / (0.76f - FirstBounce); return 0.55f * 4 * q * (1 - q); }
        if (p < 0.94f) { float q = (p - 0.76f) / 0.18f; return 0.14f * 4 * q * (1 - q); }
        return 0;
    }

    private void Land(Flight f)
    {
        f.Landed = true;
        f.Die.Basis = f.Rest.Scaled(Vector3.One * f.Die.Size);
        f.Die.Position = f.To;
        var (thrown, wrong) = Tally[f.Die.Kind];
        int shown = f.Die.FaceUp();
        bool right = shown == f.Face;
        Tally[f.Die.Kind] = (thrown + 1, wrong + (right ? 0 : 1));
        if (!right) GD.PrintErr($"Dice: a {f.Die.Kind} meant to show face {f.Face} came to rest on {shown}.");
        f.Die.Highlight(shown);
        f.OnLanded?.Invoke();
    }
}
