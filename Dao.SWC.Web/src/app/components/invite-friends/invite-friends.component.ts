import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FriendDto } from '../../models/dtos/friend.dto';
import { FriendsService } from '../../services/friends.service';
import { NotificationService } from '../../services/notification.service';

/**
 * Invite friends into the current room (shown while the room is waiting for players).
 */
@Component({
  selector: 'app-invite-friends',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="invite-friends text-start">
      <h6 class="mb-2"><i class="bi bi-people me-2"></i>Invite friends</h6>
      @if (candidates().length === 0) {
        <p class="small text-muted mb-0">
          @if (friends.friends().length === 0) {
            Add friends from the <a routerLink="/play">lobby</a> to invite them here.
          } @else {
            All your friends are already in this room.
          }
        </p>
      } @else {
        <ul class="list-unstyled mb-0">
          @for (friend of candidates(); track friend.userId) {
            <li class="d-flex align-items-center gap-2 py-1">
              <span class="presence-dot" [class.online]="friend.isOnline"></span>
              <span class="flex-grow-1 text-truncate small">{{ friend.name }}</span>
              @if (invited().has(friend.userId)) {
                <span class="badge bg-success">Invited</span>
              } @else {
                <button
                  class="btn btn-sm btn-outline-light"
                  [disabled]="sending() === friend.userId"
                  [attr.title]="friend.isOnline ? null : 'Offline: they will see the invite when they come online'"
                  (click)="invite(friend)"
                >
                  Invite
                </button>
              }
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: [
    `
      .invite-friends {
        margin-top: 1.5rem;
        padding: 1rem;
        background: rgba(255, 255, 255, 0.08);
        border-radius: 0.5rem;
        max-width: 360px;
        margin-left: auto;
        margin-right: auto;
      }
      .presence-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.3);
        flex-shrink: 0;
      }
      .presence-dot.online {
        background: #2ecc71;
      }
    `,
  ],
})
export class InviteFriendsComponent {
  protected friends = inject(FriendsService);
  private notifications = inject(NotificationService);

  /** Usernames already in the room. */
  readonly playerNames = input<string[]>([]);

  protected invited = signal<Set<string>>(new Set());
  protected sending = signal<string | null>(null);

  protected candidates = computed(() => {
    const inRoom = new Set(this.playerNames().map((n) => n.toLowerCase()));
    return this.friends
      .friends()
      .filter(
        (f) => !inRoom.has(f.name.toLowerCase()) && !inRoom.has((f.email ?? '').toLowerCase()),
      );
  });

  async invite(friend: FriendDto): Promise<void> {
    this.sending.set(friend.userId);
    try {
      await this.friends.invite(friend.userId);
      this.invited.update((s) => new Set(s).add(friend.userId));
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Could not send invite.', 5000);
    } finally {
      this.sending.set(null);
    }
  }
}
