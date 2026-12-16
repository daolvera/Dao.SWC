using Dao.SWC.Core.Friends;

namespace Dao.SWC.Services.Friends;

public class GameInviteStore(TimeProvider timeProvider) : IGameInviteStore
{
    public static readonly TimeSpan InviteLifetime = TimeSpan.FromMinutes(30);

    private readonly Dictionary<string, List<GameInvite>> _invites = [];
    private readonly Lock _lock = new();

    public void Add(string toUserId, GameInvite invite)
    {
        lock (_lock)
        {
            if (!_invites.TryGetValue(toUserId, out var list))
            {
                list = [];
                _invites[toUserId] = list;
            }
            // One invite per room: re-inviting refreshes it.
            list.RemoveAll(i => i.RoomCode == invite.RoomCode);
            list.Add(invite);
        }
    }

    public IReadOnlyList<GameInvite> GetForUser(string userId)
    {
        lock (_lock)
        {
            if (!_invites.TryGetValue(userId, out var list))
            {
                return [];
            }
            var cutoff = timeProvider.GetUtcNow().UtcDateTime - InviteLifetime;
            list.RemoveAll(i => i.SentAt < cutoff);
            return list.OrderByDescending(i => i.SentAt).ToList();
        }
    }

    public void Remove(string userId, string roomCode)
    {
        lock (_lock)
        {
            if (_invites.TryGetValue(userId, out var list))
            {
                list.RemoveAll(i => i.RoomCode == roomCode);
            }
        }
    }

    public void RemoveRoom(string roomCode)
    {
        lock (_lock)
        {
            foreach (var list in _invites.Values)
            {
                list.RemoveAll(i => i.RoomCode == roomCode);
            }
        }
    }
}
