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
    public int FigureId { get; private set; }

    private IReadOnlyList<StandardMaterial3D> _materials = Array.Empty<StandardMaterial3D>();
    private Color[] _baseColors = Array.Empty<Color>();
    private Node3D? _bob;
    private float _phase;
    private float _time;
    private Label3D _markers = null!;
    private MeshInstance3D _selectedRing = null!;
    private MeshInstance3D _activeRing = null!;
    private StandardMaterial3D _activeMaterial = null!;
    private Color _ownerColor;
    private Tween? _flash;

    public bool Selected => _selectedRing.Visible;
    public bool Active => _activeRing.Visible;

    public static FigureView Create(Figure figure, UnitCard card, int seat)
    {
        var view = new FigureView { FigureId = figure.Id, Name = $"Figure{figure.Id}" };
        view._ownerColor = VisualCatalog.PlayerColor(seat);
        // A fixed phase per figure id, so the figures don't bob in step and every run looks the same.
        var rng = new RandomNumberGenerator { Seed = (ulong)(figure.Id + 1) * 2654435761UL };
        view._phase = rng.Randf() * Mathf.Tau;

        float radius, height;
        if (VisualCatalog.FigureScene(card.VisualId) is { } scene)
        {
            radius = card.Kind == UnitKind.Squad ? 0.25f : 0.35f;
            height = card.Kind == UnitKind.Squad ? 0.8f : 1.1f;
            var model = scene.Instantiate<Node3D>();
            view.AddChild(model);
            view._bob = model;
        }
        else
        {
            var model = VisualCatalog.BuildFigure(card, seat);
            model.Root.RotationDegrees = new Vector3(0, VisualCatalog.FigureFacing(seat), 0);
            view.AddChild(model.Root);
            radius = model.Radius;
            height = model.Height;
            view._materials = model.Materials;
            view._baseColors = model.Materials.Select(m => m.AlbedoColor).ToArray();
            view._bob = model.Root.GetNodeOrNull<Node3D>(FigureModels.BodyName);
        }

        var pick = new StaticBody3D();
        pick.SetMeta(FigureMeta, figure.Id);
        pick.AddChild(new CollisionShape3D
        {
            Shape = new CapsuleShape3D { Radius = radius + 0.05f, Height = Math.Max(height, 2f * (radius + 0.05f)) },
            Position = new Vector3(0, height / 2f, 0),
        });
        view.AddChild(pick);

        view._selectedRing = Ring(radius + 0.14f, radius + 0.21f, new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.SelectedRing,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
        });
        view._activeMaterial = new StandardMaterial3D
        {
            AlbedoColor = view._ownerColor.Lightened(0.25f),
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
        };
        view._activeRing = Ring(radius + 0.03f, radius + 0.12f, view._activeMaterial);
        view.AddChild(view._selectedRing);
        view.AddChild(view._activeRing);

        view.AddChild(new Label3D
        {
            Text = card.Name.Split(' ')[^1],
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.25f, 0),
            FontSize = 48,
            PixelSize = 0.006f,
            OutlineSize = 12,
            Modulate = Colors.White,
        });
        view._markers = new Label3D
        {
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.7f, 0),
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
            _activeRing.Scale = new Vector3(s, 0.35f, s);
            _activeMaterial.AlbedoColor = _activeMaterial.AlbedoColor with { A = 0.45f + 0.55f * pulse };
        }
    }

    private void ApplyBob()
    {
        if (_bob is null) return;
        float wave = Mathf.Sin(_time * Mathf.Tau / Pacing.IdleBobPeriod + _phase);
        _bob.Position = new Vector3(0, BobAmplitude * 0.5f * (1f + wave), 0);
    }

    /// <summary>Shows the order markers on this figure above its name, such as "I · III". Empty text hides them.</summary>
    public void SetMarkers(string text)
    {
        _markers.Text = text;
        _markers.Visible = text.Length > 0;
    }

    /// <summary>A gold ring at the base: this is the figure you've chosen.</summary>
    public void SetSelected(bool selected) => _selectedRing.Visible = selected;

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
