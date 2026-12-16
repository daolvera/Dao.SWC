using Dao.SWC.Core.Friends;

namespace Dao.SWC.Services.Friends;

public class UserPresenceTracker : IUserPresenceTracker
{
    private readonly Dictionary<string, HashSet<string>> _connections = [];
    private readonly Lock _lock = new();

    public bool Connect(string userId, string connectionId)
    {
        lock (_lock)
        {
            if (!_connections.TryGetValue(userId, out var set))
            {
                set = [];
                _connections[userId] = set;
            }
            var wasOffline = set.Count == 0;
            set.Add(connectionId);
            return wasOffline;
        }
    }

    public bool Disconnect(string userId, string connectionId)
    {
        lock (_lock)
        {
            if (!_connections.TryGetValue(userId, out var set) || !set.Remove(connectionId))
            {
                return false;
            }
            if (set.Count > 0)
            {
                return false;
            }
            _connections.Remove(userId);
            return true;
        }
    }

    public bool IsOnline(string userId)
    {
        lock (_lock)
        {
            return _connections.ContainsKey(userId);
        }
    }
}
