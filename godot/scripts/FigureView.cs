using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>One figure on the board: a placeholder capsule (or a model from VisualCatalog) with a name label and the human's order markers.</summary>
public partial class FigureView : Node3D
{
    public const string FigureMeta = "figure_id";
    public int FigureId { get; private set; }

    private MeshInstance3D? _body;
    private StandardMaterial3D? _material;
    private Color _baseColor;
    private Label3D _markers = null!;

    public static FigureView Create(Figure figure, UnitCard card, int seat)
    {
        var view = new FigureView { FigureId = figure.Id, Name = $"Figure{figure.Id}" };
        view._baseColor = VisualCatalog.PlayerColor(seat);
        float radius = card.Kind == UnitKind.Squad ? 0.22f : 0.3f;
        float height = card.Kind == UnitKind.Squad ? 0.8f : 1.1f;

        if (VisualCatalog.FigureScene(card.VisualId) is { } scene)
        {
            view.AddChild(scene.Instantiate());
        }
        else
        {
            view._material = new StandardMaterial3D { AlbedoColor = view._baseColor };
            view._body = new MeshInstance3D
            {
                Mesh = new CapsuleMesh { Radius = radius, Height = height },
                MaterialOverride = view._material,
                Position = new Vector3(0, height / 2f, 0),
            };
            view.AddChild(view._body);
        }

        var pick = new StaticBody3D();
        pick.SetMeta(FigureMeta, figure.Id);
        pick.AddChild(new CollisionShape3D
        {
            Shape = new CapsuleShape3D { Radius = radius + 0.05f, Height = height },
            Position = new Vector3(0, height / 2f, 0),
        });
        view.AddChild(pick);

        view.AddChild(new Label3D
        {
            Text = card.Kind == UnitKind.Squad ? card.Name.Split(' ')[^1] : card.Name.Split(' ')[^1],
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.35f, 0),
            FontSize = 48,
            PixelSize = 0.006f,
            OutlineSize = 12,
            Modulate = Colors.White,
        });
        view._markers = new Label3D
        {
            Billboard = BaseMaterial3D.BillboardModeEnum.Enabled,
            Position = new Vector3(0, height + 0.8f, 0),
            FontSize = 64,
            PixelSize = 0.009f,
            OutlineSize = 16,
            Modulate = VisualCatalog.MarkerColor,
            Visible = false,
        };
        view.AddChild(view._markers);
        return view;
    }

    /// <summary>Shows the order markers on this figure above its name, such as "I · III". Empty text hides them.</summary>
    public void SetMarkers(string text)
    {
        _markers.Text = text;
        _markers.Visible = text.Length > 0;
    }

    public void Flash(Color color)
    {
        if (_material == null) return;
        _material.AlbedoColor = color;
        var tween = CreateTween().SetPauseMode(Tween.TweenPauseMode.Stop);
        tween.TweenProperty(_material, "albedo_color", _baseColor, Pacing.FlashFade);
    }

    public static int? FigureOf(Node node) => node.HasMeta(FigureMeta) ? node.GetMeta(FigureMeta).AsInt32() : null;
}
