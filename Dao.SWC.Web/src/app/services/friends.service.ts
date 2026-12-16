import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { Alignment } from '../models/dtos/card.dto';
import {
  FriendRequestOutcome,
  FriendsOverviewDto,
  GameInviteDto,
} from '../models/dtos/friend.dto';
import { DeckService } from './deck.service';
import { GameHubService } from './game-hub.service';
import { NotificationService } from './notification.service';

const LAST_DECK_KEY = 'swc_last_deck';

export interface RememberedDeck {
  deckId: number;
  playAsAlignment: Alignment | null;
}

/**
 * Friends list, presence and game invites.
 *
 * Started once from the app root for signed-in users so that the hub stays
 * connected and invites reach you on any page, not just the lobby.
 */
@Injectable({
  providedIn: 'root',
})
export class FriendsService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private gameHub = inject(GameHubService);
  private deckService = inject(DeckService);
  private notifications = inject(NotificationService);
  private baseUrl = `${environment.apiUrl}/api/friends`;
  private started = false;

  readonly overview = signal<FriendsOverviewDto>({ friends: [], incoming: [], outgoing: [] });
  readonly pendingInvites = signal<GameInviteDto[]>([]);
  readonly loading = signal(false);

  readonly friends = computed(() => this.overview().friends);
  readonly incomingCount = computed(() => this.overview().incoming.length);
  readonly onlineFriends = computed(() => this.friends().filter((f) => f.isOnline));

  /** Connect to the hub, load friends and invites, and listen for live updates. */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    this.gameHub.friendsChanged$.subscribe(() => this.refresh());
    this.gameHub.reconnected$.subscribe(() => {
      this.refresh();
      this.loadPendingInvites();
    });
    this.gameHub.friendPresenceChanged$.subscribe(({ userId, isOnline }) => {
      this.overview.update((o) => ({
        ...o,
        friends: o.friends.map((f) => (f.userId === userId ? { ...f, isOnline } : f)),
      }));
    });
    this.gameHub.gameInviteReceived$.subscribe((invite) => {
      this.pendingInvites.update((list) => [
        invite,
        ...list.filter((i) => i.roomCode !== invite.roomCode),
      ]);
    });
    this.gameHub.gameInviteDeclined$.subscribe((name) => {
      this.notifications.info(`${name} declined your invite.`);
    });

    await this.refresh();
    try {
      await this.gameHub.connect();
      await this.loadPendingInvites();
    } catch {
      // The lobby and game room surface connection errors; invites just won't be live.
    }
  }

  async refresh(): Promise<void> {
    this.loading.set(true);
    try {
      this.overview.set(await firstValueFrom(this.http.get<FriendsOverviewDto>(this.baseUrl)));
    } catch {
      // Keep the last known list.
    } finally {
      this.loading.set(false);
    }
  }

  /** Returns a short message describing what happened. Throws with the server's reason on failure. */
  async sendRequest(email: string): Promise<string> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ outcome: FriendRequestOutcome }>(`${this.baseUrl}/requests`, { email }),
      );
      await this.refresh();
      return res.outcome === FriendRequestOutcome.Accepted
        ? `You and ${email} are now friends.`
        : `Friend request sent to ${email}.`;
    } catch (err) {
      throw new Error(this.errorMessage(err, 'Could not send friend request.'));
    }
  }

  async acceptRequest(id: number): Promise<void> {
    await firstValueFrom(this.http.post(`${this.baseUrl}/requests/${id}/accept`, {}));
    await this.refresh();
  }

  /** Decline an incoming request or cancel an outgoing one. */
  async deleteRequest(id: number): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.baseUrl}/requests/${id}`));
    await this.refresh();
  }

  async removeFriend(friendUserId: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.baseUrl}/${encodeURIComponent(friendUserId)}`));
    await this.refresh();
  }

  isFriend(nameOrEmail: string): boolean {
    const key = nameOrEmail.toLowerCase();
    return this.friends().some(
      (f) => f.name.toLowerCase() === key || f.email?.toLowerCase() === key,
    );
  }

  hasPendingRequestWith(nameOrEmail: string): boolean {
    const key = nameOrEmail.toLowerCase();
    const { incoming, outgoing } = this.overview();
    return [...incoming, ...outgoing].some(
      (r) => r.name.toLowerCase() === key || r.email?.toLowerCase() === key,
    );
  }

  // Invites

  async invite(friendUserId: string): Promise<void> {
    await this.gameHub.inviteFriend(friendUserId);
  }

  async loadPendingInvites(): Promise<void> {
    try {
      this.pendingInvites.set(await this.gameHub.getPendingInvites());
    } catch {
      // Not connected yet; live invites will still arrive.
    }
  }

  async declineInvite(invite: GameInviteDto): Promise<void> {
    this.dropInvite(invite.roomCode);
    await this.gameHub.declineInvite(invite.roomCode);
  }

  /**
   * Join the invited room. Uses the deck you last played with when it's still valid,
   * so accepting an invite from a regular opponent is one click; otherwise opens the
   * lobby with the room code filled in so you can pick a deck.
   */
  async acceptInvite(invite: GameInviteDto): Promise<void> {
    this.dropInvite(invite.roomCode);

    const remembered = await this.getUsableRememberedDeck();
    if (remembered) {
      try {
        await this.gameHub.connect();
        await this.gameHub.joinRoom(
          invite.roomCode,
          remembered.deckId,
          remembered.playAsAlignment ?? undefined,
        );
        await this.router.navigate(['/play', invite.roomCode]);
        return;
      } catch (err) {
        this.notifications.warning(
          err instanceof Error ? err.message : 'Could not join automatically. Pick a deck to join.',
        );
      }
    }

    await this.router.navigate(['/play'], { queryParams: { join: invite.roomCode } });
  }

  /** Remember the deck used for the last game so invites can be accepted in one click. */
  rememberDeck(deckId: number, playAsAlignment: Alignment | null): void {
    const value: RememberedDeck = { deckId, playAsAlignment };
    localStorage.setItem(LAST_DECK_KEY, JSON.stringify(value));
  }

  getRememberedDeck(): RememberedDeck | null {
    try {
      const raw = localStorage.getItem(LAST_DECK_KEY);
      return raw ? (JSON.parse(raw) as RememberedDeck) : null;
    } catch {
      return null;
    }
  }

  private async getUsableRememberedDeck(): Promise<RememberedDeck | null> {
    const remembered = this.getRememberedDeck();
    if (!remembered) return null;
    try {
      const decks = await firstValueFrom(this.deckService.getUserDecks());
      const deck = decks.find((d) => d.id === remembered.deckId && d.isValid);
      if (!deck) return null;
      // Neutral decks need a side; without one, let the user choose in the lobby.
      if (deck.alignment === Alignment.Neutral && remembered.playAsAlignment == null) return null;
      return remembered;
    } catch {
      return null;
    }
  }

  private dropInvite(roomCode: string): void {
    this.pendingInvites.update((list) => list.filter((i) => i.roomCode !== roomCode));
  }

  private errorMessage(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      return err.error?.error ?? fallback;
    }
    return err instanceof Error ? err.message : fallback;
  }
}
