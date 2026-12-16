using Dao.SWC.Core.GameRoom;

namespace Dao.SWC.Core.Friends;

public record FriendDto(string UserId, string Name, string? Email, bool IsOnline, DateTime Since);

public record FriendRequestDto(int Id, string UserId, string Name, string? Email, DateTime CreatedAt);

public record FriendsOverviewDto(
    IReadOnlyList<FriendDto> Friends,
    IReadOnlyList<FriendRequestDto> Incoming,
    IReadOnlyList<FriendRequestDto> Outgoing
);

public record SendFriendRequestDto(string Email);

public enum FriendRequestOutcome
{
    Sent,
    /// <summary>The other user had already asked us, so the request was accepted instead.</summary>
    Accepted,
    UserNotFound,
    CannotFriendSelf,
    AlreadyFriends,
    AlreadyRequested,
}

public record FriendRequestResult(FriendRequestOutcome Outcome, string? TargetUserId = null)
{
    public bool Success => Outcome is FriendRequestOutcome.Sent or FriendRequestOutcome.Accepted;

    public string? Error =>
        Outcome switch
        {
            FriendRequestOutcome.UserNotFound => "No player found with that email.",
            FriendRequestOutcome.CannotFriendSelf => "You can't add yourself as a friend.",
            FriendRequestOutcome.AlreadyFriends => "You're already friends.",
            FriendRequestOutcome.AlreadyRequested => "A friend request is already pending.",
            _ => null,
        };
}

/// <summary>
/// An invitation for a friend to join a game room.
/// </summary>
public record GameInvite(
    string RoomCode,
    string FromUserId,
    string FromName,
    RoomType RoomType,
    DateTime SentAt
);

public record GameInviteDto(string RoomCode, string FromUserId, string FromName, RoomType RoomType, DateTime SentAt)
{
    public static GameInviteDto From(GameInvite invite) =>
        new(invite.RoomCode, invite.FromUserId, invite.FromName, invite.RoomType, invite.SentAt);
}
