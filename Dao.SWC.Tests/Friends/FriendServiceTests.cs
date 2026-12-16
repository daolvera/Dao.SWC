using Dao.SWC.Core.Entities;
using Dao.SWC.Core.Friends;
using Dao.SWC.Services.Data;
using Dao.SWC.Services.Friends;
using Microsoft.EntityFrameworkCore;

namespace Dao.SWC.Tests.Friends;

[TestClass]
public class FriendServiceTests
{
    private SwcDbContext _db = null!;
    private UserPresenceTracker _presence = null!;
    private FriendService _service = null!;

    [TestInitialize]
    public void Setup()
    {
        var options = new DbContextOptionsBuilder<SwcDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .Options;
        _db = new SwcDbContext(options);
        _presence = new UserPresenceTracker();
        _service = new FriendService(_db, _presence);

        foreach (var (id, email) in new[] { ("a", "alice@test.com"), ("b", "bob@test.com"), ("c", "carol@test.com") })
        {
            _db.Users.Add(new AppUser
            {
                Id = id,
                UserName = email,
                NormalizedUserName = email.ToUpperInvariant(),
                Email = email,
                NormalizedEmail = email.ToUpperInvariant(),
            });
        }
        _db.SaveChanges();
    }

    [TestCleanup]
    public void Cleanup() => _db.Dispose();

    [TestMethod]
    public async Task SendRequest_ByEmail_CreatesPendingRequest()
    {
        var result = await _service.SendRequestAsync("a", " Bob@Test.com ");

        Assert.AreEqual(FriendRequestOutcome.Sent, result.Outcome);
        Assert.AreEqual("b", result.TargetUserId);

        var bob = await _service.GetOverviewAsync("b");
        Assert.HasCount(1, bob.Incoming);
        Assert.AreEqual("a", bob.Incoming[0].UserId);
        Assert.IsEmpty(bob.Friends);

        var alice = await _service.GetOverviewAsync("a");
        Assert.HasCount(1, alice.Outgoing);
    }

    [TestMethod]
    public async Task SendRequest_RejectsUnknownSelfAndDuplicates()
    {
        Assert.AreEqual(FriendRequestOutcome.UserNotFound, (await _service.SendRequestAsync("a", "nobody@test.com")).Outcome);
        Assert.AreEqual(FriendRequestOutcome.CannotFriendSelf, (await _service.SendRequestAsync("a", "alice@test.com")).Outcome);

        await _service.SendRequestAsync("a", "bob@test.com");
        Assert.AreEqual(FriendRequestOutcome.AlreadyRequested, (await _service.SendRequestAsync("a", "bob@test.com")).Outcome);
    }

    [TestMethod]
    public async Task SendRequest_WhenOtherUserAlreadyAsked_AcceptsInstead()
    {
        await _service.SendRequestAsync("a", "bob@test.com");

        var result = await _service.SendRequestAsync("b", "alice@test.com");

        Assert.AreEqual(FriendRequestOutcome.Accepted, result.Outcome);
        Assert.IsTrue(await _service.AreFriendsAsync("a", "b"));
        Assert.AreEqual(FriendRequestOutcome.AlreadyFriends, (await _service.SendRequestAsync("a", "bob@test.com")).Outcome);
    }

    [TestMethod]
    public async Task AcceptRequest_OnlyAddresseeCanAccept()
    {
        await _service.SendRequestAsync("a", "bob@test.com");
        var requestId = (await _service.GetOverviewAsync("b")).Incoming[0].Id;

        Assert.IsNull(await _service.AcceptRequestAsync("a", requestId));
        Assert.IsNull(await _service.AcceptRequestAsync("c", requestId));

        Assert.AreEqual("a", await _service.AcceptRequestAsync("b", requestId));
        Assert.IsTrue(await _service.AreFriendsAsync("b", "a"));
        CollectionAssert.AreEqual(new[] { "b" }, (await _service.GetFriendIdsAsync("a")).ToArray());
        CollectionAssert.AreEqual(new[] { "a" }, (await _service.GetFriendIdsAsync("b")).ToArray());
    }

    [TestMethod]
    public async Task DeleteRequest_EitherSideCanDeclineOrCancel_ButNotOthers()
    {
        await _service.SendRequestAsync("a", "bob@test.com");
        var requestId = (await _service.GetOverviewAsync("b")).Incoming[0].Id;

        Assert.IsFalse(await _service.DeleteRequestAsync("c", requestId));
        Assert.IsTrue(await _service.DeleteRequestAsync("a", requestId));
        Assert.IsEmpty((await _service.GetOverviewAsync("b")).Incoming);
    }

    [TestMethod]
    public async Task RemoveFriend_DeletesLinkForBothUsers()
    {
        await _service.SendRequestAsync("a", "bob@test.com");
        await _service.SendRequestAsync("b", "alice@test.com");

        Assert.IsTrue(await _service.RemoveFriendAsync("b", "a"));
        Assert.IsFalse(await _service.AreFriendsAsync("a", "b"));
        Assert.IsFalse(await _service.RemoveFriendAsync("a", "b"));
    }

    [TestMethod]
    public async Task Overview_ListsOnlineFriendsFirst()
    {
        await _service.SendRequestAsync("a", "bob@test.com");
        await _service.SendRequestAsync("b", "alice@test.com");
        await _service.SendRequestAsync("a", "carol@test.com");
        await _service.SendRequestAsync("c", "alice@test.com");
        _presence.Connect("c", "conn-1");

        var friends = (await _service.GetOverviewAsync("a")).Friends;

        Assert.HasCount(2, friends);
        Assert.AreEqual("c", friends[0].UserId);
        Assert.IsTrue(friends[0].IsOnline);
        Assert.IsFalse(friends[1].IsOnline);
    }
}

[TestClass]
public class UserPresenceTrackerTests
{
    [TestMethod]
    public void ReportsTransitionsOnlyOnFirstAndLastConnection()
    {
        var tracker = new UserPresenceTracker();

        Assert.IsTrue(tracker.Connect("u", "1"));
        Assert.IsFalse(tracker.Connect("u", "2"));
        Assert.IsTrue(tracker.IsOnline("u"));

        Assert.IsFalse(tracker.Disconnect("u", "1"));
        Assert.IsTrue(tracker.IsOnline("u"));
        Assert.IsTrue(tracker.Disconnect("u", "2"));
        Assert.IsFalse(tracker.IsOnline("u"));
        Assert.IsFalse(tracker.Disconnect("u", "2"));
    }
}

[TestClass]
public class GameInviteStoreTests
{
    private sealed class FakeTime(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [TestMethod]
    public void ReinvitingSameRoomReplacesInvite_AndExpiredInvitesDrop()
    {
        var time = new FakeTime(new DateTimeOffset(2026, 1, 1, 12, 0, 0, TimeSpan.Zero));
        var store = new GameInviteStore(time);
        var sent = time.Now.UtcDateTime;

        store.Add("b", new GameInvite("ROOM01", "a", "alice", Core.GameRoom.RoomType.OneVsOne, sent));
        store.Add("b", new GameInvite("ROOM01", "a", "alice", Core.GameRoom.RoomType.OneVsOne, sent.AddMinutes(1)));
        store.Add("b", new GameInvite("ROOM02", "c", "carol", Core.GameRoom.RoomType.TwoVsTwo, sent));

        Assert.HasCount(2, store.GetForUser("b"));

        store.RemoveRoom("ROOM02");
        Assert.HasCount(1, store.GetForUser("b"));

        time.Now = time.Now + GameInviteStore.InviteLifetime + TimeSpan.FromMinutes(2);
        Assert.IsEmpty(store.GetForUser("b"));
    }
}
