using Dao.SWC.Core.Entities;
using Dao.SWC.Core.Friends;
using Dao.SWC.Services.Data;
using Microsoft.EntityFrameworkCore;

namespace Dao.SWC.Services.Friends;

public class FriendService(SwcDbContext dbContext, IUserPresenceTracker presence) : IFriendService
{
    private static string NameOf(AppUser user) => user.UserName ?? user.DisplayName ?? "User";

    public async Task<FriendsOverviewDto> GetOverviewAsync(string userId)
    {
        var links = await dbContext
            .Friendships.AsNoTracking()
            .Where(f => f.RequesterId == userId || f.AddresseeId == userId)
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .ToListAsync();

        var friends = links
            .Where(f => f.Status == FriendshipStatus.Accepted)
            .Select(f =>
            {
                var other = f.RequesterId == userId ? f.Addressee! : f.Requester!;
                return new FriendDto(
                    other.Id,
                    NameOf(other),
                    other.Email,
                    presence.IsOnline(other.Id),
                    f.AcceptedAt ?? f.CreatedAt
                );
            })
            .OrderByDescending(f => f.IsOnline)
            .ThenBy(f => f.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var incoming = links
            .Where(f => f.Status == FriendshipStatus.Pending && f.AddresseeId == userId)
            .Select(f => new FriendRequestDto(
                f.Id,
                f.RequesterId,
                NameOf(f.Requester!),
                f.Requester!.Email,
                f.CreatedAt
            ))
            .OrderByDescending(r => r.CreatedAt)
            .ToList();

        var outgoing = links
            .Where(f => f.Status == FriendshipStatus.Pending && f.RequesterId == userId)
            .Select(f => new FriendRequestDto(
                f.Id,
                f.AddresseeId,
                NameOf(f.Addressee!),
                f.Addressee!.Email,
                f.CreatedAt
            ))
            .OrderByDescending(r => r.CreatedAt)
            .ToList();

        return new FriendsOverviewDto(friends, incoming, outgoing);
    }

    public async Task<FriendRequestResult> SendRequestAsync(string userId, string email)
    {
        var normalized = email.Trim().ToUpperInvariant();
        if (normalized.Length == 0)
        {
            return new(FriendRequestOutcome.UserNotFound);
        }

        var target = await dbContext.Users.FirstOrDefaultAsync(u =>
            u.NormalizedEmail == normalized || u.NormalizedUserName == normalized
        );
        if (target == null)
        {
            return new(FriendRequestOutcome.UserNotFound);
        }
        if (target.Id == userId)
        {
            return new(FriendRequestOutcome.CannotFriendSelf, target.Id);
        }

        var existing = await FindLinkAsync(userId, target.Id);
        if (existing != null)
        {
            if (existing.Status == FriendshipStatus.Accepted)
            {
                return new(FriendRequestOutcome.AlreadyFriends, target.Id);
            }
            if (existing.RequesterId == userId)
            {
                return new(FriendRequestOutcome.AlreadyRequested, target.Id);
            }

            // They already asked us: treat our request as accepting theirs.
            existing.Status = FriendshipStatus.Accepted;
            existing.AcceptedAt = DateTime.UtcNow;
            await dbContext.SaveChangesAsync();
            return new(FriendRequestOutcome.Accepted, target.Id);
        }

        dbContext.Friendships.Add(new Friendship { RequesterId = userId, AddresseeId = target.Id });
        await dbContext.SaveChangesAsync();
        return new(FriendRequestOutcome.Sent, target.Id);
    }

    public async Task<string?> AcceptRequestAsync(string userId, int requestId)
    {
        var request = await dbContext.Friendships.FirstOrDefaultAsync(f =>
            f.Id == requestId && f.AddresseeId == userId && f.Status == FriendshipStatus.Pending
        );
        if (request == null)
        {
            return null;
        }

        request.Status = FriendshipStatus.Accepted;
        request.AcceptedAt = DateTime.UtcNow;
        await dbContext.SaveChangesAsync();
        return request.RequesterId;
    }

    public async Task<bool> DeleteRequestAsync(string userId, int requestId)
    {
        var request = await dbContext.Friendships.FirstOrDefaultAsync(f =>
            f.Id == requestId
            && f.Status == FriendshipStatus.Pending
            && (f.AddresseeId == userId || f.RequesterId == userId)
        );
        if (request == null)
        {
            return false;
        }

        dbContext.Friendships.Remove(request);
        await dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> RemoveFriendAsync(string userId, string friendUserId)
    {
        var link = await FindLinkAsync(userId, friendUserId);
        if (link == null || link.Status != FriendshipStatus.Accepted)
        {
            return false;
        }

        dbContext.Friendships.Remove(link);
        await dbContext.SaveChangesAsync();
        return true;
    }

    public async Task<bool> AreFriendsAsync(string userId, string otherUserId)
    {
        var link = await FindLinkAsync(userId, otherUserId);
        return link?.Status == FriendshipStatus.Accepted;
    }

    public async Task<IReadOnlyList<string>> GetFriendIdsAsync(string userId)
    {
        return await dbContext
            .Friendships.AsNoTracking()
            .Where(f =>
                f.Status == FriendshipStatus.Accepted
                && (f.RequesterId == userId || f.AddresseeId == userId)
            )
            .Select(f => f.RequesterId == userId ? f.AddresseeId : f.RequesterId)
            .ToListAsync();
    }

    private Task<Friendship?> FindLinkAsync(string a, string b) =>
        dbContext.Friendships.FirstOrDefaultAsync(f =>
            (f.RequesterId == a && f.AddresseeId == b) || (f.RequesterId == b && f.AddresseeId == a)
        );
}
