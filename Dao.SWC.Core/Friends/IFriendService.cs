namespace Dao.SWC.Core.Friends;

public interface IFriendService
{
    Task<FriendsOverviewDto> GetOverviewAsync(string userId);

    /// <summary>Send a friend request to the user with the given email.</summary>
    Task<FriendRequestResult> SendRequestAsync(string userId, string email);

    /// <summary>Accept an incoming request. Returns the requester's user id, or null if not found.</summary>
    Task<string?> AcceptRequestAsync(string userId, int requestId);

    /// <summary>Decline an incoming request or cancel an outgoing one.</summary>
    Task<bool> DeleteRequestAsync(string userId, int requestId);

    Task<bool> RemoveFriendAsync(string userId, string friendUserId);

    Task<bool> AreFriendsAsync(string userId, string otherUserId);

    Task<IReadOnlyList<string>> GetFriendIdsAsync(string userId);
}

/// <summary>
/// Tracks which users currently have a live hub connection.
/// </summary>
public interface IUserPresenceTracker
{
    /// <summary>Returns true if this was the user's first connection (they just came online).</summary>
    bool Connect(string userId, string connectionId);

    /// <summary>Returns true if this was the user's last connection (they just went offline).</summary>
    bool Disconnect(string userId, string connectionId);

    bool IsOnline(string userId);
}

/// <summary>
/// Holds pending game invites in memory (game rooms are in-memory too).
/// </summary>
public interface IGameInviteStore
{
    void Add(string toUserId, GameInvite invite);

    IReadOnlyList<GameInvite> GetForUser(string userId);

    void Remove(string userId, string roomCode);

    /// <summary>Remove every invite pointing at a room (e.g. when it closes).</summary>
    void RemoveRoom(string roomCode);
}
