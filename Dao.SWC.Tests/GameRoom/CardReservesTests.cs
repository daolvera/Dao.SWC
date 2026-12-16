using Dao.SWC.Core.Enums;
using Dao.SWC.Core.GameRoom;
using Dao.SWC.Services.Data;
using Dao.SWC.Services.GameRoom;
using Microsoft.EntityFrameworkCore;

namespace Dao.SWC.Tests.GameRoom;

[TestClass]
public class CardReservesTests
{
    private const string RoomCode = "RSRV";
    private const string UserId = "user-1";

    private GameRoomService _service = null!;
    private GameRoomStorage _storage = null!;
    private GamePlayer _player = null!;

    [TestInitialize]
    public void Setup()
    {
        var options = new DbContextOptionsBuilder<SwcDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;
        _storage = new GameRoomStorage();
        // Card image service is not used by any of the methods under test.
        _service = new GameRoomService(new SwcDbContext(options), _storage, null!);

        _player = new GamePlayer { UserId = UserId, DisplayName = "Player One" };
        var room = new Core.GameRoom.GameRoom { RoomCode = RoomCode, HostUserId = UserId };
        room.Players.Add(_player);
        _storage.Rooms[RoomCode] = room;
    }

    private CardInstance AddCardInPlay(CardType type = CardType.Unit, bool inReserves = false)
    {
        var card = new CardInstance
        {
            CardName = "Test",
            CardType = type,
            Zone = CardZone.PlayArea,
            Arena = "ground",
            IsInReserves = inReserves,
        };
        _player.Cards.Add(card);
        return card;
    }

    // --- Toggle ---

    [TestMethod]
    public async Task ToggleCardReserves_CardInPlay_TogglesOnAndOff()
    {
        var card = AddCardInPlay();

        var result = await _service.ToggleCardReservesAsync(RoomCode, UserId, card.InstanceId);
        Assert.IsNotNull(result);
        Assert.IsTrue(card.IsInReserves);

        await _service.ToggleCardReservesAsync(RoomCode, UserId, card.InstanceId);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task ToggleCardReserves_CardNotInPlay_ReturnsNull()
    {
        var card = new CardInstance { Zone = CardZone.Hand };
        _player.Cards.Add(card);

        var result = await _service.ToggleCardReservesAsync(RoomCode, UserId, card.InstanceId);

        Assert.IsNull(result);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task ToggleCardReserves_OtherPlayersCard_ReturnsNull()
    {
        var card = AddCardInPlay();

        var result = await _service.ToggleCardReservesAsync(RoomCode, "someone-else", card.InstanceId);

        Assert.IsNull(result);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task ToggleCardReserves_UnknownRoom_ReturnsNull()
    {
        var card = AddCardInPlay();

        var result = await _service.ToggleCardReservesAsync("NOPE", UserId, card.InstanceId);

        Assert.IsNull(result);
    }

    // --- Reset when leaving play ---

    [TestMethod]
    [DataRow(CardZone.Hand)]
    [DataRow(CardZone.Deck)]
    [DataRow(CardZone.Discard)]
    [DataRow(CardZone.BuildZone)]
    public void LeavingPlayArea_ClearsReserves(CardZone zone)
    {
        var card = AddCardInPlay(inReserves: true);

        card.Zone = zone;

        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public void StayingInPlayArea_KeepsReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        card.Zone = CardZone.PlayArea;

        Assert.IsTrue(card.IsInReserves);
    }

    [TestMethod]
    public async Task DiscardCard_ClearsReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        await _service.DiscardCardAsync(RoomCode, UserId, card.InstanceId);

        Assert.AreEqual(CardZone.Discard, card.Zone);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task ReturnToHand_ClearsReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        await _service.ReturnToHandAsync(RoomCode, UserId, card.InstanceId);

        Assert.AreEqual(CardZone.Hand, card.Zone);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task MoveToBuild_ClearsReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        await _service.MoveToBuildAsync(RoomCode, UserId, card.InstanceId);

        Assert.AreEqual(CardZone.BuildZone, card.Zone);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task PutOnBottomOfDeck_ClearsReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        await _service.PutOnBottomOfDeckAsync(RoomCode, UserId, card.InstanceId);

        Assert.AreEqual(CardZone.Deck, card.Zone);
        Assert.IsFalse(card.IsInReserves);
    }

    [TestMethod]
    public async Task DiscardBattleAndMissionCards_ClearsReserves()
    {
        var battle = AddCardInPlay(CardType.Battle, inReserves: true);

        await _service.DiscardBattleAndMissionCardsAsync(RoomCode, UserId);

        Assert.AreEqual(CardZone.Discard, battle.Zone);
        Assert.IsFalse(battle.IsInReserves);
    }

    [TestMethod]
    public async Task CardReplayedAfterDiscard_IsNotInReserves()
    {
        var card = AddCardInPlay(inReserves: true);

        await _service.DiscardCardAsync(RoomCode, UserId, card.InstanceId);
        card.Zone = CardZone.PlayArea; // back into play by any route

        Assert.IsFalse(card.IsInReserves);
    }
}
