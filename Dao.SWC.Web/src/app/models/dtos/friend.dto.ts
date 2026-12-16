import { RoomType } from './game.dto';

export interface FriendDto {
  userId: string;
  name: string;
  email: string | null;
  isOnline: boolean;
  since: string;
}

export interface FriendRequestDto {
  id: number;
  userId: string;
  name: string;
  email: string | null;
  createdAt: string;
}

export interface FriendsOverviewDto {
  friends: FriendDto[];
  incoming: FriendRequestDto[];
  outgoing: FriendRequestDto[];
}

export interface GameInviteDto {
  roomCode: string;
  fromUserId: string;
  fromName: string;
  roomType: RoomType;
  sentAt: string;
}

/** Server-side FriendRequestOutcome, serialized as a number. */
export enum FriendRequestOutcome {
  Sent = 0,
  Accepted = 1,
}
