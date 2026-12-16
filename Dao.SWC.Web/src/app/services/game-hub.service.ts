import { inject, Injectable, signal } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { environment } from '../../environments/environment';
import { Alignment } from '../models/dtos/card.dto';
import {
  CardInstanceDto,
  ChatMessage,
  DiceRolledEvent,
  EquipmentResultDto,
  GameRoomDto,
  PilotResultDto,
  PlayCardResultDto,
  RoomType,
  StackResultDto,
} from '../models/dtos/game.dto';
import { GameInviteDto } from '../models/dtos/friend.dto';
import { AuthService } from './auth.service';

interface SignalRTokenResponse {
  accessToken: string;
}

@Injectable({
  providedIn: 'root',
})
export class GameHubService {
  private hubConnection: signalR.HubConnection | null = null;
  private authService = inject(AuthService);
  private _currentRoomCode: string | null = null;
  private _currentUser: string | null = null;
  private _accessToken: string | null = null;
  private _pendingError: string | null = null;

  // Connection state
  public isConnected = signal(false);
  public connectionError = signal<string | null>(null);

  // Event subjects for components to subscribe to
  public roomUpdated$ = new Subject<GameRoomDto>();
  public diceRolled$ = new Subject<DiceRolledEvent>();
  public kicked$ = new Subject<string>();
  public error$ = new Subject<string>();
  public chatMessage$ = new Subject<ChatMessage>();

  // Friends & invites
  public friendPresenceChanged$ = new Subject<{ userId: string; isOnline: boolean }>();
  public friendsChanged$ = new Subject<void>();
  public gameInviteReceived$ = new Subject<GameInviteDto>();
  public gameInviteDeclined$ = new Subject<string>();
  /** Emits after a dropped connection comes back (presence and invites may be stale). */
  public reconnected$ = new Subject<void>();

  get currentUser(): string | null {
    return this._currentUser;
  }

  async connect(maxRetries = 3): Promise<void> {
    if (this.hubConnection?.state === signalR.HubConnectionState.Connected) {
      return;
    }

    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        await this.attemptConnect();
        return; // Success
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        console.warn(`SignalR connection attempt ${attempt}/${maxRetries} failed:`, lastError.message);

        if (attempt < maxRetries) {
          // Exponential backoff: 1s, 2s, 4s (capped at 5s)
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          console.log(`Retrying in ${delay}ms...`);
          await this.delay(delay);
        }
      }
    }

    // All retries exhausted
    this.connectionError.set('Failed to connect to game server after multiple attempts');
    this.isConnected.set(false);
    throw lastError ?? new Error('Connection failed');
  }

  private async attemptConnect(): Promise<void> {
    // Fetch the access token for SignalR (WebSockets can't use cookies)
    const tokenFetched = await this.fetchAccessToken();
    if (!tokenFetched) {
      throw new Error('Failed to fetch SignalR access token');
    }

    const hubUrl = environment.apiUrl + '/gamehub';

    this.hubConnection = new signalR.HubConnectionBuilder()
      .withUrl(hubUrl, {
        withCredentials: true,
        accessTokenFactory: () => this._accessToken ?? '',
      })
      .withAutomaticReconnect([0, 1000, 2000, 5000, 10000]) // Retry delays after disconnect
      .configureLogging(signalR.LogLevel.Information)
      .build();

    this.setupEventHandlers();

    await this.hubConnection.start();
    this.isConnected.set(true);
    this.connectionError.set(null);
    console.log('SignalR Connected');
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async fetchAccessToken(): Promise<boolean> {
    try {
      const response = await fetch(environment.apiUrl + '/Auth/signalr-token', {
        credentials: 'include',
      });
      if (response.ok) {
        const data: SignalRTokenResponse = await response.json();
        this._accessToken = data.accessToken;
        return true;
      } else {
        console.error('Failed to fetch SignalR token:', response.status);
        this._accessToken = null;
        return false;
      }
    } catch (err) {
      console.error('Error fetching SignalR token:', err);
      this._accessToken = null;
      return false;
    }
  }

  async disconnect(): Promise<void> {
    if (this.hubConnection) {
      await this.hubConnection.stop();
      this.isConnected.set(false);
      this._currentRoomCode = null;
    }
  }

  private setupEventHandlers(): void {
    if (!this.hubConnection) return;

    // Room state updates
    this.hubConnection.on('RoomUpdated', (room: GameRoomDto) => {
      this.roomUpdated$.next(room);
    });

    // Dice roll results
    this.hubConnection.on('DiceRolled', (event: DiceRolledEvent) => {
      this.diceRolled$.next(event);
    });

    // Player was kicked
    this.hubConnection.on('Kicked', (reason: string) => {
      this.kicked$.next(reason);
      this._currentRoomCode = null;
    });

    // Error messages - also store as pending error for invoke operations
    this.hubConnection.on('Error', (message: string) => {
      this._pendingError = message;
      this.error$.next(message);
    });

    // Chat messages
    this.hubConnection.on('ChatMessageReceived', (username: string, message: string) => {
      this.chatMessage$.next({ username, message });
    });

    this.hubConnection.on('FriendPresenceChanged', (userId: string, isOnline: boolean) => {
      this.friendPresenceChanged$.next({ userId, isOnline });
    });

    this.hubConnection.on('FriendsChanged', () => {
      this.friendsChanged$.next();
    });

    this.hubConnection.on('GameInviteReceived', (invite: GameInviteDto) => {
      this.gameInviteReceived$.next(invite);
    });

    this.hubConnection.on('GameInviteDeclined', (name: string) => {
      this.gameInviteDeclined$.next(name);
    });

    this.hubConnection.onreconnecting(() => {
      this.isConnected.set(false);
    });

    this.hubConnection.onreconnected(() => {
      this.isConnected.set(true);
      if (this._currentRoomCode) {
        this.reconnect(this._currentRoomCode);
      }
      this.reconnected$.next();
    });

    this.hubConnection.onclose(() => {
      this.isConnected.set(false);
    });
  }

  // Room management

  async createRoom(
    roomType: RoomType,
    deckId: number,
    playAsAlignment?: Alignment,
  ): Promise<string> {
    if (!this.hubConnection) throw new Error('Not connected');
    const roomCode = await this.hubConnection.invoke<string>(
      'CreateRoom',
      roomType,
      deckId,
      playAsAlignment ?? null,
    );
    this._currentRoomCode = roomCode;
    localStorage.setItem('swc_last_room_code', roomCode);
    return roomCode;
  }

  async joinRoom(roomCode: string, deckId: number, playAsAlignment?: Alignment): Promise<void> {
    if (!this.hubConnection) throw new Error('Not connected');

    // Clear any pending error before the invoke
    this._pendingError = null;

    const room = await this.hubConnection.invoke<GameRoomDto | null>(
      'JoinRoom',
      roomCode,
      deckId,
      playAsAlignment ?? null,
    );

    if (!room) {
      // Use the specific error from the server if available
      const errorMessage =
        this._pendingError ||
        'Failed to join room. The room may not exist or your deck may be invalid.';
      this._pendingError = null;
      throw new Error(errorMessage);
    }

    this._currentRoomCode = roomCode;
    this._currentUser = this.extractUsername(room);
    localStorage.setItem('swc_last_room_code', roomCode);
    this.roomUpdated$.next(room);
  }

  async reconnect(roomCode: string): Promise<void> {
    if (!this.hubConnection) throw new Error('Not connected');
    const room = await this.hubConnection.invoke<GameRoomDto>('Reconnect', roomCode);
    this._currentRoomCode = roomCode;
    this._currentUser = this.extractUsername(room);
    localStorage.setItem('swc_last_room_code', roomCode);
    this.roomUpdated$.next(room);
  }

  async leaveRoom(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('LeaveRoom', this._currentRoomCode);
    this._currentRoomCode = null;
    localStorage.removeItem('swc_last_room_code');
  }

  // Friends & invites

  /** Invite a friend to the room you're in. Throws with the server's reason on failure. */
  async inviteFriend(friendUserId: string): Promise<void> {
    if (!this.hubConnection) throw new Error('Not connected');
    this._pendingError = null;
    const ok = await this.hubConnection.invoke<boolean>('InviteFriend', friendUserId);
    if (!ok) {
      const message = this._pendingError || 'Could not send invite';
      this._pendingError = null;
      throw new Error(message);
    }
  }

  async getPendingInvites(): Promise<GameInviteDto[]> {
    if (!this.hubConnection) return [];
    return await this.hubConnection.invoke<GameInviteDto[]>('GetPendingInvites');
  }

  async declineInvite(roomCode: string): Promise<void> {
    if (!this.hubConnection) return;
    await this.hubConnection.invoke('DeclineInvite', roomCode);
  }

  async kickPlayer(username: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('KickPlayer', username);
  }

  async startGame(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('StartGame');
  }

  // Game actions

  async drawCards(count: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('DrawCards', count);
  }

  async playCard(cardInstanceId: string, arena: string): Promise<PlayCardResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected', card: null, wasAutoStacked: false };
    }
    return await this.hubConnection.invoke<PlayCardResultDto>('PlayCard', cardInstanceId, arena);
  }

  async discardCard(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('DiscardCard', cardInstanceId);
  }

  async returnToHand(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ReturnToHand', cardInstanceId);
  }

  async toggleTap(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleTap', cardInstanceId);
  }

  async shuffleDeck(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ShuffleDeck');
  }

  async rollDice(numberOfDice: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('RollDice', numberOfDice);
  }

  async viewDeck(): Promise<CardInstanceDto[]> {
    if (!this.hubConnection || !this._currentRoomCode) return [];
    return await this.hubConnection.invoke<CardInstanceDto[]>('ViewDeck');
  }

  async takeFromDeck(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('TakeFromDeck', cardInstanceId);
  }

  async reorderDeck(cardInstanceIds: string[]): Promise<boolean> {
    if (!this.hubConnection || !this._currentRoomCode) return false;
    return await this.hubConnection.invoke<boolean>('ReorderDeck', cardInstanceIds);
  }

  async updateForce(force: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('UpdateForce', force);
  }

  async toggleFaceDown(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleFaceDown', cardInstanceId);
  }

  async setCounter(cardInstanceId: string, counter: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('SetCounter', cardInstanceId, counter);
  }

  async removeCounter(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('RemoveCounter', cardInstanceId);
  }

  async setDamage(cardInstanceId: string, damage: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('SetDamage', cardInstanceId, damage);
  }

  async removeDamage(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('RemoveDamage', cardInstanceId);
  }

  async playCardFaceDown(cardInstanceId: string, arena: string): Promise<PlayCardResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected', card: null, wasAutoStacked: false };
    }
    return await this.hubConnection.invoke<PlayCardResultDto>('PlayCardFaceDown', cardInstanceId, arena);
  }

  async moveToBuild(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('MoveToBuild', cardInstanceId);
  }

  async toggleArenaRetreat(arena: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleArenaRetreat', arena);
  }

  async toggleCardRetreat(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleCardRetreat', cardInstanceId);
  }

  async toggleCardReserves(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleCardReserves', cardInstanceId);
  }

  async moveFromBuild(cardInstanceId: string, arena: string): Promise<PlayCardResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', card: null, wasAutoStacked: false };
    }
    return await this.hubConnection.invoke<PlayCardResultDto>('MoveFromBuild', cardInstanceId, arena);
  }

  async updateBuildCounter(buildCounter: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('UpdateBuildCounter', buildCounter);
  }

  async moveFromBuildToHand(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('MoveFromBuildToHand', cardInstanceId);
  }

  async untapAll(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('UntapAll');
  }

  async putOnBottomOfDeck(cardInstanceId: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('PutOnBottomOfDeck', cardInstanceId);
  }

  async discardBattleAndMissionCards(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('DiscardBattleAndMissionCards');
  }

  async restartGame(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('RestartGame');
  }

  async selectRestartDeck(deckId: number, playAsAlignment?: Alignment): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('SelectRestartDeck', deckId, playAsAlignment ?? null);
  }

  // Card Stacking methods

  async stackCard(cardToStackId: string, targetCardId: string): Promise<StackResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', topCard: null };
    }
    return await this.hubConnection.invoke<StackResultDto>(
      'StackCard',
      cardToStackId,
      targetCardId,
    );
  }

  async setStackTop(
    currentTopCardId: string,
    newTopCardId: string,
  ): Promise<StackResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', topCard: null };
    }
    return await this.hubConnection.invoke<StackResultDto>(
      'SetStackTop',
      currentTopCardId,
      newTopCardId,
    );
  }

  async getStackableCards(cardInstanceId: string): Promise<CardInstanceDto[]> {
    if (!this.hubConnection || !this._currentRoomCode) return [];
    return await this.hubConnection.invoke<CardInstanceDto[]>('GetStackableCards', cardInstanceId);
  }

  async canPlayVersionedCard(cardInstanceId: string): Promise<boolean> {
    if (!this.hubConnection || !this._currentRoomCode) return true;
    return await this.hubConnection.invoke<boolean>('CanPlayVersionedCard', cardInstanceId);
  }

  // Chat

  async sendChatMessage(message: string): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('SendChatMessage', message);
  }

  // Bidding

  async submitBid(bid: number): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('SubmitBid', bid);
  }

  async revealBids(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('RevealBids');
  }

  async hideBids(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('HideBids');
  }

  async clearBid(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ClearBid');
  }

  // Hand visibility

  async toggleShowHandToOpponents(): Promise<void> {
    if (!this.hubConnection || !this._currentRoomCode) return;
    await this.hubConnection.invoke('ToggleShowHandToOpponents');
  }

  // Piloting

  async addPilot(pilotCardId: string, targetUnitId: string): Promise<PilotResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', pilotCard: null, unitCard: null };
    }
    return await this.hubConnection.invoke<PilotResultDto>('AddPilot', pilotCardId, targetUnitId);
  }

  async removePilot(pilotCardId: string): Promise<PilotResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', pilotCard: null, unitCard: null };
    }
    return await this.hubConnection.invoke<PilotResultDto>('RemovePilot', pilotCardId);
  }

  async getPilotableUnits(pilotCardId: string): Promise<CardInstanceDto[]> {
    if (!this.hubConnection || !this._currentRoomCode) return [];
    return await this.hubConnection.invoke<CardInstanceDto[]>('GetPilotableUnits', pilotCardId);
  }

  // Equipment

  async addEquipment(equipmentCardId: string, targetUnitId: string): Promise<EquipmentResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', equipmentCard: null, unitCard: null };
    }
    return await this.hubConnection.invoke<EquipmentResultDto>('AddEquipment', equipmentCardId, targetUnitId);
  }

  async removeEquipment(equipmentCardId: string): Promise<EquipmentResultDto> {
    if (!this.hubConnection || !this._currentRoomCode) {
      return { success: false, errorMessage: 'Not connected to a room', equipmentCard: null, unitCard: null };
    }
    return await this.hubConnection.invoke<EquipmentResultDto>('RemoveEquipment', equipmentCardId);
  }

  async getEquippableUnits(equipmentCardId: string): Promise<CardInstanceDto[]> {
    if (!this.hubConnection || !this._currentRoomCode) return [];
    return await this.hubConnection.invoke<CardInstanceDto[]>('GetEquippableUnits', equipmentCardId);
  }

  private extractUsername(room: GameRoomDto): string | null {
    const user = this.authService.userInfo();
    return user?.name ?? user?.email ?? null;
  }
}
