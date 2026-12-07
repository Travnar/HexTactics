using System;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>One scrollable page of rules. <b>Close</b> (or Esc) raises <see cref="Closed"/>.</summary>
public partial class HowToPlayPanel : Control
{
    public event Action? Closed;

    private ScrollContainer _scroll = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(680, 0) };
        box.AddThemeConstantOverride("separation", 10);
        box.AddChild(Ui.Heading("How to play"));

        var text = Ui.Rich(16);
        text.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        text.Text = RulesText();
        _scroll = new ScrollContainer
        {
            CustomMinimumSize = new Vector2(680, 460),
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled,
        };
        _scroll.AddChild(text);
        box.AddChild(_scroll);

        var close = Ui.Button("Close", () => Closed?.Invoke());
        close.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        box.AddChild(close);
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) { _scroll.ScrollVertical = 0; close.GrabFocus(); } };
        Visible = false;
    }

    private static string RulesText()
    {
        string gold = Ui.Hex(UiTheme.Accent);
        string H(string s) => $"[color=#{gold}][b]{s}[/b][/color]\n";
        return
            H("The goal") +
            "Rival warbands meet on a rugged hex field. The last team with figures standing wins. If more than one team " +
            $"is still standing after the last round ({Constants.MaxRounds} unless the match settings say otherwise), the team with the most life left wins.\n\n" +
            H("Match settings") +
            $"Before a match you can change how many rounds it lasts and how many points each army gets ({Constants.ArmyPointBudget} by default), " +
            "and how the armies are drafted. Copies allowed is the standard draft: a hero once per army, a squad as often as your " +
            "points allow. One per army lets nothing repeat within an army. One per match gives each card to one army only: " +
            "players take turns picking a card at a time, back and forth, until everyone passes. Online the host sets them in the lobby.\n\n" +
            H("Orders") +
            $"Each round begins with every player secretly placing {Constants.OrdersPerRound} numbered order markers " +
            "(I, II and III) on their own units, and a Feint marker (F) as well. A unit may hold more than one. Once turns begin, " +
            "everyone sees where the face-down markers sit (a ? on their army cards for each) but not which is which, until each " +
            "order is revealed on its turn. The Feint is never revealed and does nothing: it is there to keep the other side " +
            "guessing which unit will move. To place a marker, drag it from the holder beside your cards onto one of your " +
            "cards, or click it and then click a card or one of that unit's figures. Drag a placed marker to another card, or " +
            "off the cards to take it back, and confirm once all four are down.\n\n" +
            H("Initiative") +
            $"Once orders are placed, every player rolls a d{Constants.InitiativeDieSides}; the highest goes first and ties roll again. " +
            "Turns then run Order I for every player in initiative order, then Order II, then Order III.\n\n" +
            H("Activation") +
            "When your order is revealed, the unit holding it acts: first move its figures, then attack with them. " +
            "Once any figure of the unit attacks, it can no longer move this activation. A unit wiped out before its marker " +
            "comes up loses that turn. Press End activation when you are done.\n\n" +
            H("Height") +
            "The field is built from stacked columns. Stepping up costs extra movement, and a figure can't climb a rise taller " +
            $"than its Climb. A figure attacking from higher ground rolls {Constants.HeightBonusDice} extra die; a defender " +
            "standing above its attacker gets the same bonus on defense.\n\n" +
            H("Dice") +
            "Combat dice have six faces: two Blades, two Shields, one Crest and one blank. On attack every Blade is a hit; on " +
            "defense every Shield blocks one hit. The Crest counts on both rolls, as a hit when attacking and a block when " +
            "defending. Each hit not blocked is one wound. The attack dice roll in from the left and the defense dice from " +
            "the right; dice that don't count grey out. When one of your figures defends, its dice shake in your hand: " +
            "click them, or Roll defense, to throw.\n\n" +
            H("Disengaging") +
            $"Moving a figure away from an enemy standing next to it gives that enemy a free disengage strike: {Constants.DisengageDice} " +
            "attack die with no defense roll. Some abilities let a figure slip away without one.\n\n" +
            H("Facing") +
            "Every figure faces one side of its hex (the wedge on its base points the way) and sees the half of the field " +
            "in front of it, the line straight out to either side included. It can only attack, aim a special attack or " +
            "power, or strike an enemy leaving its side, at what it sees. An attack on a figure that doesn't see its attacker " +
            $"comes from behind and rolls {Constants.BehindBonusDice} extra attack die (special attacks get no such die), and " +
            "the defender doesn't turn to meet it. When a figure ends a move you choose which way it faces, free: click one " +
            "of the arrows around the destination, or click the hex again to face the way it last stepped. A large figure " +
            "looks out from its head and its tail is its back; choosing its facing swings the tail round behind the head, " +
            "which can draw disengage strikes from enemies only the old tail stood beside. A figure that hasn't moved can " +
            "turn in place instead: select it and click one of the arrows round it. That uses up its move, but it can " +
            "still attack afterwards. Nobody turns once its unit has attacked, and nobody turns on the enemy's turn.\n\n" +
            H("Watchful") +
            "A watchful figure sees all round: it attacks, aims and strikes a leaving enemy in any direction, and no attack " +
            "on it ever comes from behind.\n\n" +
            H("Falling") +
            $"Climbing down is free, but a figure can only drop {Constants.SafeDrop} levels in one step and land safely. Each level " +
            $"beyond that rolls a fall die (at most {Constants.MaxFallDice}) with no defense, and every hit is a wound. A moving figure " +
            "takes the gentlest way down it can.\n\n" +
            H("Flying") +
            "A flying figure moves over height, water, figures and terrain pieces, and every step costs one move point. It " +
            "never falls, but it can't land on a figure or a terrain piece. Only enemies beside the hex it takes off from, and " +
            "not beside where it lands, get a disengage strike; nothing it passes on the way can strike it.\n\n" +
            H("Gaol Bell") +
            $"While a bellwarden stands, every other friendly figure within {Constants.AuraRange} hexes of it rolls {Constants.AuraBonus} " +
            "extra defense die. Two bells over the same figure still give only the one die.\n\n" +
            H("Spite") +
            "A figure with Spite punishes a clumsy blow: when a melee attack on it rolls fewer hits than its blocks, " +
            $"the attacker takes {Constants.SpiteWounds} wound. Ranged attacks are safe from it.\n\n" +
            H("Mend") +
            $"When a mender's turn ends and it made no attack, one wounded friend beside it heals {Constants.MendHeal} wound: the most " +
            "wounded one, if there's a choice. A mender never heals itself.\n\n" +
            H("Undermine") +
            "Higher ground gives a defender no extra die against an attack from a figure with Undermine. The attacker's own " +
            "height, and every other defense die, still count.\n\n" +
            H("Special attacks") +
            "Some cards have a special attack: a button under the card when you choose the figure. It replaces all of that " +
            "figure's attacks this turn. Press it, then click a lit hex to aim (the hexes it would hit light up, and the " +
            "message names everyone caught) and click again to use it. A line burns down several hexes in a row; a burst " +
            "hits a hex you can see and everything beside it. One attack roll is made, and every figure caught rolls its " +
            "own defense, friends included, so aim with care.\n\n" +
            H("Powers") +
            "A few cards have a power instead: used the same way as a special attack (a button, a lit hex, two clicks) and " +
            "in place of attacking, but it moves figures rather than hurting them. Chain Exchange trades places with a friend; " +
            "Slip the Chain steps to any empty hex in range with no path and no disengage strikes; Rekindle calls a fallen " +
            "figure of one of your common squads back onto a hex beside the caster, at full life (the squad that has lost " +
            "the most comes first; heroes never return). A figure arriving this way burns on lava, opens a coffer and holds " +
            "a shrine, as if it had moved there.\n\n" +
            H("Large figures") +
            "A few figures, such as Old Tether the Gaol Ox, stand on a long base over two hexes: a head and a tail. Moving, the " +
            "head steps from hex to hex and the tail follows onto the hex the head left, so a large figure turns as it goes; " +
            "it can't step back onto its own tail, and both hexes it ends on must be clear and the same height (it can straddle " +
            "a rise on the way, but never stops half up one). Anything that measures to it, " +
            "attacks, sight, disengaging, auras, measures from the nearer of its two hexes, and it stands as high as the " +
            "higher one. Either hex opens a coffer or holds a shrine. It is too heavy to drag, carry, swap or blink. A large " +
            "figure that flies, such as Ruinmaw, flies head first over anything and lands with its tail on the hex its head " +
            "last flew over; both hexes must be clear and level.\n\n" +
            H("Carrying") +
            "A carrier, such as Brakka Haulbreaker, can take a few friendly figures of the kinds its card names along when it " +
            "moves. Click its destination once, then click a lit figure beside it and a lit hex beside the destination to " +
            "set that figure down on (click it again to leave it behind); click the destination again, or Move, to go. " +
            "Carried figures take no disengage strikes and can still act on their own turn. If the carrier is struck down " +
            "on the way, they never leave.\n\n" +
            H("The omen die") +
            $"Some abilities roll the omen die, a {Constants.OmenDieSides}-sided die, and work on the number the card asks for " +
            "or more. An omen strike wounds its target with no defense roll; an omen ward can turn aside every wound an " +
            "attack would deal.\n\n" +
            H("Unique and common units") +
            "Heroes are unique: an army can have each only once. Squads are common: on the draft screen, - and + take " +
            "as many of them as your points and start zone allow. Each copy is its own unit, with its own orders, and is " +
            "numbered (I, II) on your army cards.\n\n" +
            H("Kin and calling") +
            "Every card names its kin (what it is, such as Human or Ashborn) and its calling (what it does, such as Warden " +
            "or Mystic). Some abilities only help one kin or calling, such as a hymn that steadies only Ashborn.\n\n" +
            H("Shrines") +
            "Some hexes hold a glowing shrine. While one of your figures stands on a shrine, your whole team holds it: " +
            $"an Ember Shrine gives every attack {Constants.ShrineBonus} extra die, an Iron Shrine every defense {Constants.ShrineBonus} extra die, " +
            $"and a Wind Shrine every figure {Constants.ShrineBonus} extra move point. Step off, or fall, and the shrine is free again.\n\n" +
            H("Sealed coffers") +
            "Some hexes hold a small iron-bound chest. Nobody knows what is inside until a figure stops on it (or is dragged " +
            "onto it) and breaks it open; passing over does nothing. Half hold a shrine stone, and the hex becomes that shrine " +
            $"for good. A salve heals the figure up to {Constants.CofferSalve} wounds; a snare deals it {Constants.CofferSnare} " +
            "wound with no defense roll. Each coffer opens once.\n\n" +
            H("Controls") +
            "Click a highlighted figure to choose it. Blue hexes are moves: click once to preview the path, again to move. " +
            "Red hexes are targets: click one to see the odds, then Roll. Right-drag orbits the camera, middle-drag or WASD pans, " +
            "and the wheel zooms. Esc backs out of a choice or pauses the game.\n\n" +
            H("Playing online") +
            "Play online, then Host a game: your friends join with your address and the port (24680 unless you change it). " +
            "The lobby shows the address to share. On the same home network that is all; over the internet, forward that " +
            "port on your router to your computer, or have everyone install Tailscale, which puts your computers on one " +
            "private network without touching the router, and share your Tailscale address instead. Everyone needs the " +
            "same version of the game, with the same cards.\n" +
            "To keep strangers out, type a Room password before you host; friends type the same one before they join, and " +
            "anyone without it is turned away. It isn't saved and isn't encrypted, so don't reuse an important password. " +
            "The host can also Kick a player from the lobby.\n" +
            "In the lobby the host picks the map, the teams and which seats the computer plays; each player drafts their " +
            "army and presses Ready, and the host starts the match. Teammates see each other's orders and Feint. The menu " +
            "doesn't pause an online match. If someone drops out or leaves, the computer plays their seat; they can come " +
            "back by joining again under the same name, and take their seat back at the end of the turn being played. If " +
            "the host leaves, the match ends for everyone.";
    }
}
