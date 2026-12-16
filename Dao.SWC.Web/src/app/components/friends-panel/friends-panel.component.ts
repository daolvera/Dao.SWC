import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FriendDto } from '../../models/dtos/friend.dto';
import { FriendsService } from '../../services/friends.service';
import { ModalService } from '../../services/modal.service';
import { NotificationService } from '../../services/notification.service';
import { ConfirmModalComponent } from '../confirm-modal/confirm-modal.component';

/**
 * Manage friends: add by email, answer requests, see who's online.
 */
@Component({
  selector: 'app-friends-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <div class="card h-100">
      <div class="card-header d-flex align-items-center">
        <h5 class="mb-0 flex-grow-1">
          <i class="bi bi-people me-2"></i>Friends
        </h5>
        @if (friends.incomingCount() > 0) {
          <span class="badge bg-danger">{{ friends.incomingCount() }} new</span>
        }
      </div>
      <div class="card-body">
        <form class="input-group mb-3" (ngSubmit)="add()">
          <input
            type="email"
            class="form-control"
            name="friendEmail"
            placeholder="Add a friend by email"
            aria-label="Friend's email"
            [(ngModel)]="email"
            required
          />
          <button class="btn btn-primary" type="submit" [disabled]="!email.trim() || adding()">
            @if (adding()) {
              <span class="spinner-border spinner-border-sm"></span>
            } @else {
              <i class="bi bi-person-plus"></i>
            }
            <span class="ms-1">Add</span>
          </button>
        </form>

        @if (friends.overview().incoming.length > 0) {
          <h6 class="text-muted small text-uppercase">Requests</h6>
          <ul class="list-group mb-3">
            @for (req of friends.overview().incoming; track req.id) {
              <li class="list-group-item d-flex align-items-center gap-2">
                <span class="flex-grow-1 text-truncate">{{ req.name }}</span>
                <button class="btn btn-sm btn-success" (click)="accept(req.id)">Accept</button>
                <button class="btn btn-sm btn-outline-secondary" (click)="decline(req.id)">
                  Decline
                </button>
              </li>
            }
          </ul>
        }

        @if (friends.friends().length === 0) {
          <p class="text-muted mb-2">
            No friends yet. Add the people you play with regularly, then invite them straight
            into your room.
          </p>
        } @else {
          <h6 class="text-muted small text-uppercase">
            {{ friends.onlineFriends().length }} of {{ friends.friends().length }} online
          </h6>
          <ul class="list-group mb-3">
            @for (friend of friends.friends(); track friend.userId) {
              <li class="list-group-item d-flex align-items-center gap-2">
                <span
                  class="presence-dot"
                  [class.online]="friend.isOnline"
                  [attr.title]="friend.isOnline ? 'Online' : 'Offline'"
                ></span>
                <span class="flex-grow-1 text-truncate">{{ friend.name }}</span>
                <button
                  class="btn btn-sm btn-link text-danger p-0"
                  [attr.aria-label]="'Remove ' + friend.name"
                  title="Remove friend"
                  (click)="remove(friend)"
                >
                  <i class="bi bi-person-dash"></i>
                </button>
              </li>
            }
          </ul>
        }

        @if (friends.overview().outgoing.length > 0) {
          <h6 class="text-muted small text-uppercase">Sent</h6>
          <ul class="list-group">
            @for (req of friends.overview().outgoing; track req.id) {
              <li class="list-group-item d-flex align-items-center gap-2">
                <span class="flex-grow-1 text-truncate text-muted">{{ req.name }}</span>
                <button class="btn btn-sm btn-link p-0" (click)="decline(req.id)">Cancel</button>
              </li>
            }
          </ul>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .presence-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: var(--bs-secondary-bg, #ccc);
        border: 1px solid var(--bs-border-color, #999);
        flex-shrink: 0;
      }
      .presence-dot.online {
        background: var(--bs-success, #198754);
        border-color: var(--bs-success, #198754);
      }
    `,
  ],
})
export class FriendsPanelComponent {
  protected friends = inject(FriendsService);
  private notifications = inject(NotificationService);
  private modal = inject(ModalService);

  protected email = '';
  protected adding = signal(false);

  async add(): Promise<void> {
    const email = this.email.trim();
    if (!email) return;
    this.adding.set(true);
    try {
      this.notifications.success(await this.friends.sendRequest(email));
      this.email = '';
    } catch (err) {
      this.notifications.error(err instanceof Error ? err.message : 'Could not add friend.', 5000);
    } finally {
      this.adding.set(false);
    }
  }

  async accept(id: number): Promise<void> {
    await this.friends.acceptRequest(id);
  }

  async decline(id: number): Promise<void> {
    await this.friends.deleteRequest(id);
  }

  async remove(friend: FriendDto): Promise<void> {
    const ref = this.modal.open(ConfirmModalComponent, { centered: true });
    const confirm = ref.componentInstance as ConfirmModalComponent;
    confirm.title = 'Remove friend';
    confirm.message = `Remove ${friend.name} from your friends?`;
    confirm.confirmText = 'Remove';
    confirm.confirmButtonClass = 'btn-danger';
    try {
      await ref.result;
    } catch {
      return; // dismissed
    }
    await this.friends.removeFriend(friend.userId);
  }
}
