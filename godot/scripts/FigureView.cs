using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// One figure on the board: a primitive miniature from <see cref="FigureModels"/> (or a model scene from VisualCatalog),
/// with a name label, the human's order markers, a gold ring when selected and a pulsing owner-colored ring while its
/// unit is active. The miniature bobs gently; that stops while the game is paused, as this node pauses with the tree.
/// </summary>
public partial class FigureView : Node3D
{
    public const string FigureMeta = "figure_id";
    /// <summary>How far a figure bobs, from its lowest to its highest point.</summary>
    private const float BobAmplitude = 0.03f;
    /// <summary>
    /// The tallest a figure's pick capsule gets, by kind: about the body, so a staff or axe raised above it doesn't
    /// take clicks meant for the hex behind. The label still sits over the model's true top.
    /// </summary>
    private const float HeroPickHeight = 1.2f, SquadPickHeight = 0.85f;
    /// <summary>How much bigger a large figure's model is than its card's ordinary one.</summary>
    private const float LargeScale = 1.45f;
    /// <summary>A large figure's long base: each end's radius, and its thickness.</summary>
    private const float LongBaseRadius = 0.6f, LongBaseThickness = 0.06f;

    public int FigureId { get; private set; }
    /// <summary>The hex under the figure's head, as playback has shown it so far (a large figure's tail follows it).</summary>
    public Hex Head { get; set; }
    /// <summary>The hex under a large figure's tail, as playback has shown it; null for a figure on one hex.</summary>
    public Hex? Tail { get; set; }
    public bool IsLarge => Tail is not null;
    /// <summary>The top of the model above the figure's origin (where the label sits, less its margin).</summary>
    public float Height { get; private set; }
    /// <summary>The miniature itself (turned to face, toppled when destroyed), or null for a scene that isn't a Node3D.</summary>
    public Node3D? Model => _model;

    private IReadOnlyList<StandardMaterial3D> _materials = Array.Empty<StandardMaterial3D>();
    private Color[] _baseColors = Array.Empty<Color>();
    private Node3D? _bob;
    private Node3D? _model;
    private Node3D? _longBase;
    private Node3D _facingPivot = null!; // the facing wedge and the front-arc shade, turned to the figure's facing
    private MeshInstance3D _frontArc = null!;
    private float _facingYaw;
    private float _headOffset;           // for a large figure, from the middle of its base to its head
    /// <summary>How the rings are stretched (across, along): 1 by 1 for a round base, an ellipse for a long one.</summary>
    private Vector2 _ringShape = Vector2.One;
    private float _phase;
    private float _time;
    private Label3D _markers = null!;
    private Label3D _name = null!;
    private CollisionShape3D _pickShape = null!;
    private MeshInstance3D _selectedRing = null!;
    private MeshInstance3D _activeRing = null!;
    private StandardMaterial3D _activeMaterial = null!;
    private Color _ownerColor;
    private Tween? _flash;
    private IFigureAnimator? _animator;

    /// <summary>True when the model has its own animations (walk, hit, death), so playback doesn't topple it whole.</summary>
    public bool Animated => _animator is not null;

    /// <summary>Plays one of the model's own animations; does nothing for a model without them.</summary>
    public void Animate(FigureAnim anim) => _animator?.Play(anim);

    /// <summary>How long the model's death animation takes, or 0 without one.</summary>
    public float DeathSeconds => _animator?.DeathSeconds ?? 0f;

    public static FigureView Create(Figure figure, UnitCard card, int seat)
    {
        var view = new FigureView { FigureId = figure.Id, Name = $"Figure{figure.Id}", Head = figure.Hex, Tail = figure.Tail };
        view._ownerColor = VisualCatalog.PlayerColor(seat);
        // A fixed phase per figure id, so the figures don't bob in step and every run looks the same.
        var rng = new RandomNumberGenerator { Seed = (ulong)(figure.Id + 1) * 2654435761UL };
        view._phase = rng.Randf() * Mathf.Tau;

        float radius, height;
        if (VisualCatalog.FigureScene(card.VisualId) is { } scene)
        {
            radius = card.Kind == UnitKind.Squad ? 0.25f : 0.35f;
            height = card.Kind == UnitKind.Squad ? 0.8f : 1.1f;
            var model = scene.Instantiate();
            view.AddChild(model);
            if (model is Node3D model3D) view._bob = view._model = model3D;
        }
        else
        {
            var model = VisualCatalog.BuildFigure(card, seat);
            view.AddChild(model.Root);
            view._model = model.Root;
            radius = model.Radius;
            height = model.Height;
            view._materials = model.Materials;
            view._baseColors = model.Materials.Select(m => m.AlbedoColor).ToArray();
            view._bob = model.Root.GetNodeOrNull<Node3D>(FigureModels.BodyName);
            view._animator = model.Animator;
        }

        if (figure.IsLarge && view._model is not null)
        {
            view._model.Scale *= LargeScale;
            radius *= LargeScale;
            height *= LargeScale;
        }

        var pick = new StaticBody3D();
        pick.SetMeta(FigureMeta, figure.Id);
        float pickRadius = radius + 0.05f;
        float pickHeight = Math.Max(Math.Min(height, card.Kind == UnitKind.Hero ? HeroPickHeight : SquadPickHeight), 2f * pickRadius);
        view._pickShape = new CollisionShape3D
        {
            Shape = new CapsuleShape3D { Radius = pickRadius, Height = pickHeight },
            Position = new Vector3(0, pickHeight / 2f, 0),
        };
        pick.AddChild(view._pickShape);
        view.AddChild(pick);
        view.Height = height;

        view._selectedRing = Ring(radius + 0.19f, radius + 0.26f, new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.SelectedRing,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
        });
        // Near-white with a tint of the owner's color, unshaded so it's full-bright whatever the light, and clear of the base
        // by a band of board so it doesn't merge into the base's own color.
        view._activeMaterial = new StandardMaterial3D
        {
            AlbedoColor = view._ownerColor.Lightened(0.6f),
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
        };
        view._activeRing = Ring(radius + 0.07f, radius + 0.16f, view._activeMaterial);
        if (figure.IsLarge) view.AddLongBase(radius);
        else
        {
            view.AddChild(view._selectedRing);
            view.AddChild(view._activeRing);
        }
        view.AddFacingMark(figure.IsLarge ? LongBaseRadius : radius);

        view._name = new Label3D
        {
            Text = card.Name.Split(' ')[^1],
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.2f, 0),
            Font = UI.UiTheme.BodyBold,
            FontSize = 48,
            PixelSize = 0.0045f,
            OutlineSize = 10,
            Modulate = Colors.White,
        };
        view.AddChild(view._name);
        view._markers = new Label3D
        {
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.6f, 0),
            Font = UI.UiTheme.BodyBold,
            FontSize = 64,
            PixelSize = 0.009f,
            OutlineSize = 16,
            Modulate = VisualCatalog.MarkerColor,
            Visible = false,
        };
        view.AddChild(view._markers);
        view.ApplyBob();
        return view;
    }

    private static MeshInstance3D Ring(float inner, float outer, StandardMaterial3D material) => new()
    {
        Mesh = new TorusMesh { InnerRadius = inner, OuterRadius = outer, Rings = 32, RingSegments = 6 },
        MaterialOverride = material,
        CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        Scale = new Vector3(1f, 0.35f, 1f), // a flat band around the base
        Position = new Vector3(0, 0.06f, 0), // just above a highlighted hex
        Visible = false,
    };

    public override void _Process(double delta)
    {
        _time += (float)delta;
        ApplyBob();
        if (_activeRing.Visible)
        {
            float pulse = 0.5f + 0.5f * Mathf.Sin(_time * Mathf.Tau / Pacing.ActiveRingPulse);
            float s = 1f + 0.08f * pulse;
            _activeRing.Scale = new Vector3(s * _ringShape.X, 0.35f, s * _ringShape.Y);
            _activeMaterial.AlbedoColor = _activeMaterial.AlbedoColor with { A = 0.6f + 0.4f * pulse };
        }
    }

    private void ApplyBob()
    {
        if (_bob is null) return;
        float wave = Mathf.Sin(_time * Mathf.Tau / Pacing.IdleBobPeriod + _phase);
        _bob.Position = new Vector3(0, BobAmplitude * 0.5f * (1f + wave), 0);
    }

    /// <summary>
    /// Turns the model to face a point on the board. At spawn (toward the board's center) it leans toward the default
    /// camera, so the figure shows its front three-quarters rather than its side; turning to face a target or the way
    /// it is moving passes <paramref name="leanToCamera"/> false to face the point squarely.
    /// </summary>
    /// <summary>
    /// A large figure's long base: a stadium in a darker owner color, reaching from the tail's hex to the head's, with the
    /// rings stretched along it. It turns with <see cref="Align"/>.
    /// </summary>
    private void AddLongBase(float radius)
    {
        float span = BoardView.HexSize * Mathf.Sqrt(3f); // centre to centre of neighbouring hexes
        var material = new StandardMaterial3D { AlbedoColor = _ownerColor.Darkened(0.45f), Roughness = 0.8f };
        _longBase = new Node3D { Name = "LongBase" };
        foreach (float z in new[] { -span / 2f, span / 2f })
            _longBase.AddChild(new MeshInstance3D
            {
                Mesh = new CylinderMesh { TopRadius = LongBaseRadius, BottomRadius = LongBaseRadius, Height = LongBaseThickness, RadialSegments = 24 },
                MaterialOverride = material,
                Position = new Vector3(0, LongBaseThickness / 2f, z),
            });
        _longBase.AddChild(new MeshInstance3D
        {
            Mesh = new BoxMesh { Size = new Vector3(2f * LongBaseRadius, LongBaseThickness, span) },
            MaterialOverride = material,
            Position = new Vector3(0, LongBaseThickness / 2f, 0),
        });
        // The rings go round the whole base: an ellipse, as long as the base and as wide as an end.
        float stretch = (span / 2f + LongBaseRadius + 0.1f) / (radius + 0.2f);
        float widen = (LongBaseRadius + 0.1f) / (radius + 0.2f);
        _ringShape = new Vector2(widen, stretch);
        foreach (var ring in new[] { _selectedRing, _activeRing })
        {
            ring.Scale = new Vector3(widen, 0.35f, stretch);
            _longBase.AddChild(ring);
        }
        AddChild(_longBase);
    }

    /// <summary>
    /// The facing wedge (a small pointer just past the front of the base) and the front-arc shade (a faint half-disc,
    /// shown while the figure is selected), on a pivot that <see cref="SetFacingYaw"/> turns.
    /// </summary>
    private void AddFacingMark(float radius)
    {
        _facingPivot = new Node3D { Name = "Facing" };
        var mark = new StandardMaterial3D { AlbedoColor = VisualCatalog.FacingMark, ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded };
        _facingPivot.AddChild(new MeshInstance3D
        {
            Mesh = new PrismMesh { Size = new Vector3(0.22f, 0.2f, 0.04f) },
            MaterialOverride = mark,
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            Rotation = new Vector3(Mathf.Pi / 2f, 0, 0), // lying flat, its point toward +Z
            Position = new Vector3(0, 0.07f, radius + 0.16f),
        });
        _frontArc = new MeshInstance3D
        {
            Mesh = HalfDisc(BoardView.HexSize * 1.7f, 24),
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = VisualCatalog.FrontArc,
                ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
                Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
                CullMode = BaseMaterial3D.CullModeEnum.Disabled,
            },
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            Position = new Vector3(0, 0.05f, 0),
            Visible = false,
        };
        _facingPivot.AddChild(_frontArc);
        AddChild(_facingPivot);
    }

    /// <summary>A flat half-disc on the XZ plane, centered on the origin and spanning the +Z half.</summary>
    private static ArrayMesh HalfDisc(float radius, int segments)
    {
        var st = new SurfaceTool();
        st.Begin(Mesh.PrimitiveType.Triangles);
        for (int i = 0; i < segments; i++)
        {
            float a0 = -Mathf.Pi / 2f + Mathf.Pi * i / segments, a1 = -Mathf.Pi / 2f + Mathf.Pi * (i + 1) / segments;
            st.AddVertex(Vector3.Zero);
            st.AddVertex(new Vector3(Mathf.Sin(a1), 0, Mathf.Cos(a1)) * radius);
            st.AddVertex(new Vector3(Mathf.Sin(a0), 0, Mathf.Cos(a0)) * radius);
        }
        return st.Commit();
    }

    /// <summary>The way the figure faces, as a yaw about the vertical (0 faces +Z).</summary>
    public float FacingYaw => _facingYaw;

    /// <summary>Faces the figure along <paramref name="direction"/> (flat; see <see cref="BoardView.DirectionVector"/>).</summary>
    public void SetFacing(Vector3 direction) => SetFacingYaw(Mathf.Atan2(direction.X, direction.Z));

    /// <summary>
    /// Turns the facing wedge and front arc, and a one-hex figure's model, to <paramref name="yaw"/>. A large figure's
    /// model and base turn with <see cref="Align"/> instead; its wedge and arc sit at its head.
    /// </summary>
    public void SetFacingYaw(float yaw)
    {
        _facingYaw = yaw;
        _facingPivot.Rotation = new Vector3(0, yaw, 0);
        _facingPivot.Position = new Vector3(Mathf.Sin(yaw), 0, Mathf.Cos(yaw)) * _headOffset;
        if (!IsLarge && _model is not null) _model.Rotation = new Vector3(0, yaw, 0);
    }

    /// <summary>Turns the model back to its facing after it leaned toward something (an attack).</summary>
    public void RestoreFacing() => SetFacingYaw(_facingYaw);

    /// <summary>Turns a large figure's base and model to lie from its tail (at <paramref name="tail"/>) to its head.</summary>
    public void Align(Vector3 head, Vector3 tail)
    {
        var along = head - tail;
        along.Y = 0;
        if (along.LengthSquared() < 0.0001f) return;
        float yaw = Mathf.Atan2(along.X, along.Z);
        if (_longBase is not null) _longBase.Rotation = new Vector3(0, yaw, 0);
        if (_model is not null) _model.Rotation = new Vector3(0, yaw, 0);
        _headOffset = BoardView.HexSize * Mathf.Sqrt(3f) / 2f;
        SetFacingYaw(yaw);
    }

    /// <summary>Turns the model to face a point; a large figure always faces along its long base instead.</summary>
    public void FaceToward(Vector3 point, bool leanToCamera = true)
    {
        if (_model is null || IsLarge) return;
        var to = point - Position;
        to.Y = 0;
        if (to.LengthSquared() < 0.0001f) return;
        to = to.Normalized();
        if (leanToCamera) to += VisualCatalog.FigureCameraLean;
        _model.Rotation = new Vector3(0, Mathf.Atan2(to.X, to.Z), 0);
    }

    /// <summary>
    /// The start of a destroyed figure's fall: it can no longer be picked or hovered, and its name, markers and rings go.
    /// </summary>
    public void BeginDestroyed()
    {
        _pickShape.Disabled = true;
        _name.Visible = false;
        _markers.Visible = false;
        _selectedRing.Visible = false;
        _activeRing.Visible = false;
        _facingPivot.Visible = false;
    }

    /// <summary>Clears any topple from the model, keeping the way it faces.</summary>
    public void Upright()
    {
        if (_model is not null) _model.Rotation = new Vector3(0, _model.Rotation.Y, 0);
        _animator?.Play(FigureAnim.Idle);
    }

    /// <summary>Shows the order markers on this figure above its name, such as "I · III". Empty text hides them.</summary>
    public void SetMarkers(string text)
    {
        _markers.Text = text;
        _markers.Visible = text.Length > 0;
    }

    /// <summary>A gold ring at the base: this is the figure you've chosen.</summary>
    public void SetSelected(bool selected)
    {
        _selectedRing.Visible = selected;
        _frontArc.Visible = selected;
    }

    /// <summary>A pulsing ring in the owner's color at the base: this figure's unit is taking its turn.</summary>
    public void SetActive(bool active) => _activeRing.Visible = active;

    /// <summary>Tints every material of the model with the color, then fades each back to its own color.</summary>
    public void Flash(Color color)
    {
        if (_materials.Count == 0) return;
        _flash?.Kill();
        _flash = CreateTween().SetPauseMode(Tween.TweenPauseMode.Stop).SetParallel();
        for (int i = 0; i < _materials.Count; i++)
        {
            _materials[i].AlbedoColor = color;
            _flash.TweenProperty(_materials[i], "albedo_color", _baseColors[i], Pacing.FlashFade);
        }
    }

    public static int? FigureOf(Node node) => node.HasMeta(FigureMeta) ? node.GetMeta(FigureMeta).AsInt32() : null;
}
