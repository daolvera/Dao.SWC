using System.Security.Claims;
using Dao.SWC.Core.Friends;
using Dao.SWC.Core.GameRoom;
using Microsoft.AspNetCore.SignalR;

namespace Dao.SWC.ApiService.Hubs;

/// <summary>
/// Friend presence and game invites. Clients address users via Clients.User(userId),
/// which SignalR resolves from the NameIdentifier claim (the AppUser id).
/// </summary>
public partial class GameHub
{
    public const string FriendPresenceChangedEvent = "FriendPresenceChanged";
    public const string GameInviteReceivedEvent = "GameInviteReceived";
    public const string GameInviteDeclinedEvent = "GameInviteDeclined";
    public const string FriendsChangedEvent = "FriendsChanged";

    private async Task TrackPresenceAsync(bool connected)
    {
        var userId = Context.UserIdentifier;
        if (userId == null)
            return;

        var changed = connected
            ? PresenceTracker.Connect(userId, Context.ConnectionId)
            : PresenceTracker.Disconnect(userId, Context.ConnectionId);
        if (!changed)
            return;

        try
        {
            var friendIds = await FriendService.GetFriendIdsAsync(userId);
            if (friendIds.Count > 0)
            {
                await Clients.Users(friendIds).SendAsync(FriendPresenceChangedEvent, userId, connected);
            }
        }
        catch (Exception ex)
        {
            // Presence is best-effort; never fail a connect/disconnect over it.
            Logger.LogWarning(ex, "Failed to broadcast presence for {UserId}", userId);
        }
    }

    /// <summary>
    /// Invite a friend to the room the caller is currently in.
    /// </summary>
    public async Task<bool> InviteFriend(string friendUserId)
    {
        var userId = Context.UserIdentifier;
        var roomCode = GetCurrentRoomCode();
        if (userId == null || roomCode == null)
        {
            await Clients.Caller.SendAsync("Error", "Join a room before inviting friends");
            return false;
        }

        var room = RoomService.GetRoom(roomCode);
        if (room == null)
        {
            await Clients.Caller.SendAsync("Error", "Room not found");
            return false;
        }
        if (room.GetPlayer(friendUserId) != null)
        {
            await Clients.Caller.SendAsync("Error", "That friend is already in the room");
            return false;
        }
        if (room.IsFull)
        {
            await Clients.Caller.SendAsync("Error", "The room is full");
            return false;
        }
        if (!await FriendService.AreFriendsAsync(userId, friendUserId))
        {
            await Clients.Caller.SendAsync("Error", "You can only invite friends");
            return false;
        }

        var fromName =
            room.GetPlayer(userId)?.DisplayName
            ?? Context.User?.FindFirstValue(ClaimTypes.Email)
            ?? "A friend";
        var invite = new GameInvite(room.RoomCode, userId, fromName, room.RoomType, DateTime.UtcNow);
        InviteStore.Add(friendUserId, invite);

        await Clients.User(friendUserId).SendAsync(GameInviteReceivedEvent, GameInviteDto.From(invite));

        Logger.LogInformation(
            "User {UserId} invited {FriendUserId} to room {RoomCode}",
            userId,
            friendUserId,
            room.RoomCode
        );
        return true;
    }

    /// <summary>
    /// Invites for the caller that still point at an open room with a free seat.
    /// </summary>
    public IReadOnlyList<GameInviteDto> GetPendingInvites()
    {
        var userId = Context.UserIdentifier;
        if (userId == null)
            return [];

        var result = new List<GameInviteDto>();
        foreach (var invite in InviteStore.GetForUser(userId))
        {
            var room = RoomService.GetRoom(invite.RoomCode);
            if (room == null || room.IsFull || room.GetPlayer(userId) != null)
            {
                InviteStore.Remove(userId, invite.RoomCode);
                continue;
            }
            result.Add(GameInviteDto.From(invite));
        }
        return result;
    }

    /// <summary>
    /// Decline an invite and let the inviter know.
    /// </summary>
    public async Task DeclineInvite(string roomCode)
    {
        var userId = Context.UserIdentifier;
        if (userId == null)
            return;

        var invite = InviteStore
            .GetForUser(userId)
            .FirstOrDefault(i => i.RoomCode.Equals(roomCode, StringComparison.OrdinalIgnoreCase));
        InviteStore.Remove(userId, roomCode.ToUpperInvariant());

        if (invite != null)
        {
            var name = Context.User?.FindFirstValue(ClaimTypes.Email) ?? "Your friend";
            await Clients.User(invite.FromUserId).SendAsync(GameInviteDeclinedEvent, name);
        }
    }
}
