import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { GameInviteDto } from '../../models/dtos/friend.dto';
import { RoomType } from '../../models/dtos/game.dto';
import { FriendsService } from '../../services/friends.service';

export function roomTypeLabel(roomType: RoomType): string {
  switch (roomType) {
    case RoomType.OneVOne:
      return '1v1';
    case RoomType.TwoVTwo:
      return '2v2';
    case RoomType.OneVTwo:
      return '1v2';
    default:
      return 'game';
  }
}

/**
 * Pop-up stack of game invites from friends. Lives in the layout so invites show on every page.
 */
@Component({
  selector: 'app-game-invites',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (friends.pendingInvites().length > 0) {
      <div class="game-invites" role="region" aria-label="Game invites">
        @for (invite of friends.pendingInvites(); track invite.roomCode) {
          <div class="card shadow invite-card">
            <div class="card-body py-2 px-3">
              <div class="d-flex align-items-center gap-2 mb-2">
                <i class="bi bi-controller text-primary"></i>
                <div class="flex-grow-1 small">
                  <strong>{{ invite.fromName }}</strong> invited you to a
                  {{ roomTypeLabel(invite.roomType) }} game
                  <span class="text-muted">({{ invite.roomCode }})</span>
                </div>
              </div>
              <div class="d-flex gap-2">
                <button
                  class="btn btn-sm btn-success flex-grow-1"
                  [disabled]="busy() === invite.roomCode"
                  (click)="accept(invite)"
                >
                  @if (busy() === invite.roomCode) {
                    <span class="spinner-border spinner-border-sm me-1"></span>
                  }
                  Join
                </button>
                <button class="btn btn-sm btn-outline-secondary" (click)="decline(invite)">
                  Decline
                </button>
              </div>
            </div>
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      .game-invites {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 1070;
        width: 320px;
        max-width: calc(100vw - 40px);
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
      }
    `,
  ],
})
export class GameInvitesComponent {
  protected friends = inject(FriendsService);
  protected readonly roomTypeLabel = roomTypeLabel;
  protected busy = signal<string | null>(null);

  async accept(invite: GameInviteDto): Promise<void> {
    this.busy.set(invite.roomCode);
    try {
      await this.friends.acceptInvite(invite);
    } finally {
      this.busy.set(null);
    }
  }

  async decline(invite: GameInviteDto): Promise<void> {
    await this.friends.declineInvite(invite);
  }
}
