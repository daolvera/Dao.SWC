using Dao.SWC.ApiService.Extensions;
using Dao.SWC.ApiService.Hubs;
using Dao.SWC.Core.Friends;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;

namespace Dao.SWC.ApiService.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class FriendsController(IFriendService friendService, IHubContext<GameHub> hubContext)
    : ControllerBase
{
    /// <summary>
    /// Get the current user's friends plus incoming and outgoing friend requests.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(FriendsOverviewDto), 200)]
    public async Task<IActionResult> GetOverview()
    {
        var overview = await friendService.GetOverviewAsync(User.GetAppUserId());
        return Ok(overview);
    }

    /// <summary>
    /// Send a friend request by email. If that player already asked you, you become friends.
    /// </summary>
    [HttpPost("requests")]
    [ProducesResponseType(typeof(FriendRequestOutcome), 200)]
    [ProducesResponseType(400)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> SendRequest([FromBody] SendFriendRequestDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Email))
        {
            return BadRequest(new { error = "Email is required." });
        }

        var result = await friendService.SendRequestAsync(User.GetAppUserId(), dto.Email);
        if (!result.Success)
        {
            return result.Outcome == FriendRequestOutcome.UserNotFound
                ? NotFound(new { error = result.Error })
                : BadRequest(new { error = result.Error });
        }

        await NotifyFriendsChangedAsync(result.TargetUserId!);
        return Ok(new { outcome = result.Outcome });
    }

    /// <summary>
    /// Accept an incoming friend request.
    /// </summary>
    [HttpPost("requests/{id:int}/accept")]
    [ProducesResponseType(204)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> AcceptRequest(int id)
    {
        var requesterId = await friendService.AcceptRequestAsync(User.GetAppUserId(), id);
        if (requesterId == null)
        {
            return NotFound();
        }

        await NotifyFriendsChangedAsync(requesterId);
        return NoContent();
    }

    /// <summary>
    /// Decline an incoming request or cancel one you sent.
    /// </summary>
    [HttpDelete("requests/{id:int}")]
    [ProducesResponseType(204)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> DeleteRequest(int id)
    {
        var deleted = await friendService.DeleteRequestAsync(User.GetAppUserId(), id);
        return deleted ? NoContent() : NotFound();
    }

    /// <summary>
    /// Remove a friend.
    /// </summary>
    [HttpDelete("{friendUserId}")]
    [ProducesResponseType(204)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> RemoveFriend(string friendUserId)
    {
        var removed = await friendService.RemoveFriendAsync(User.GetAppUserId(), friendUserId);
        if (!removed)
        {
            return NotFound();
        }

        await NotifyFriendsChangedAsync(friendUserId);
        return NoContent();
    }

    /// <summary>Tell the other user to refresh their friends list.</summary>
    private Task NotifyFriendsChangedAsync(string otherUserId) =>
        hubContext.Clients.User(otherUserId).SendAsync(GameHub.FriendsChangedEvent);
}
