namespace Dao.SWC.Core.Entities;

public enum FriendshipStatus
{
    Pending = 0,
    Accepted = 1,
}

/// <summary>
/// A friend link between two users. Created as Pending by the requester and
/// becomes Accepted once the addressee accepts. Declining or unfriending deletes the row.
/// </summary>
public class Friendship
{
    public int Id { get; set; }
    public required string RequesterId { get; set; }
    public AppUser? Requester { get; set; }
    public required string AddresseeId { get; set; }
    public AppUser? Addressee { get; set; }
    public FriendshipStatus Status { get; set; } = FriendshipStatus.Pending;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? AcceptedAt { get; set; }
}
