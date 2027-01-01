import type { Controls, Snapshot } from "../../../rooms/protocol";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import { authService } from "@/services/AuthService";
import { TerrainSampler } from "@/world/TerrainSampler";
import {
  openRoom,
  type RoomState,
  type RoomConnection,
  type RoomChatMessage,
  type RoomChatError,
} from "@/services/RoomService";

export type MultiplayerState =
  | { status: "idle" }
  | { status: "connecting" }
  | { status: "connected"; room: RoomState }
  | { status: "error"; message: string };

export type MultiplayerChatState = {
  readonly messages: readonly RoomChatMessage[];
  readonly error?: RoomChatError;
  readonly peerMuted: boolean;
};

const CHAT_HISTORY_LIMIT = 50;

export class MultiplayerController {
  private connection?: RoomConnection;

  private state: MultiplayerState = { status: "idle" };

  private attempt = 0;
  private pendingReady?: boolean;
  private pendingStart = false;
  private pendingRemovalId?: string;
  private connectAbort?: AbortController;
  private chatState: MultiplayerChatState = {
    messages: [],
    peerMuted: false,
  };
  private lastReceivedChatId = 0;
  private acknowledgedRunId?: string;

  public get currentState(): Readonly<MultiplayerState> {
    return this.state;
  }

  public get localReady(): boolean {
    if (this.state.status !== "connected") return false;
    const { room } = this.state;
    return (
      room.roster.find((player) => player.role === room.role)?.ready ?? false
    );
  }

  public get canSetReady(): boolean {
    return (
      this.state.status === "connected" &&
      this.state.room.phase === "lobby" &&
      this.state.room.players >= 2 &&
      !this.pendingStart &&
      !this.pendingRemovalId &&
      this.pendingReady === undefined
    );
  }

  public get currentChat(): MultiplayerChatState {
    return this.chatState;
  }

  private setChatState(state: MultiplayerChatState): void {
    this.chatState = state;
    EventBus.emit(EventKeys.MULTIPLAYER_CHAT_CHANGED, state);
  }

  private setState(state: MultiplayerState): void {
    this.state = state;
    if (state.status === "connected" && state.room.players < 2)
      this.setPeerMuted(false);
    this.pendingStart = false;
    if (
      state.status !== "connected" ||
      !this.pendingRemovalId ||
      !state.room.guestSeatIds?.includes(this.pendingRemovalId)
    )
      this.pendingRemovalId = undefined;
    if (
      state.status !== "connected" ||
      state.room.players < 2 ||
      this.localReady === this.pendingReady
    )
      this.pendingReady = undefined;

    EventBus.emit(EventKeys.MULTIPLAYER_STATE_CHANGED, state);
  }

  public get canStartGame(): boolean {
    return (
      this.state.status === "connected" &&
      this.canSetReady &&
      this.state.room.role === "host" &&
      this.state.room.roster.every((player) => player.ready)
    );
  }

  public startGame(): boolean {
    if (!this.canStartGame || this.state.status !== "connected") return false;
    const spawns = new TerrainSampler(this.state.room.seed).findSafeSpawns(
      this.state.room.roster.map((p) => p.role),
    );
    if (!spawns) {
      this.finish("No safe starting positions. Create a new room.");
      return false;
    }
    if (!this.connection?.startGame(spawns)) return false;
    this.pendingStart = true;
    return true;
  }

  public get canRemoveGuest(): boolean {
    return (
      this.state.status === "connected" &&
      this.canSetReady &&
      this.state.room.role === "host" &&
      !!this.state.room.guestSeatIds?.length
    );
  }

  public removeGuest(guestSeatId: string): boolean {
    if (
      !this.canRemoveGuest ||
      this.state.status !== "connected" ||
      !this.state.room.guestSeatIds?.includes(guestSeatId) ||
      !this.connection?.removeGuest(guestSeatId)
    )
      return false;
    this.pendingRemovalId = guestSeatId;
    return true;
  }

  private onPageHide = (): void => {
    this.leave();
  };

  public async connect(code?: string): Promise<void> {
    if (
      this.state.status === "connecting" ||
      this.state.status === "connected"
    ) {
      return;
    }

    const attempt = ++this.attempt;
    const session = authService.authState;

    const abort = new AbortController();
    this.connectAbort = abort;
    window.addEventListener("pagehide", this.onPageHide);
    this.setState({ status: "connecting" });
    try {
      const connection = await openRoom(
        code,
        {
          state: (room) => {
            if (attempt !== this.attempt) return;

            this.setState({ status: "connected", room });
          },

          closed: (message) => {
            if (attempt !== this.attempt) return;
            this.finish(message);
          },

          input: (frame) => {
            if (attempt === this.attempt)
              EventBus.emit(EventKeys.GUEST_INPUT, frame);
          },
          snapshot: (frame) => {
            if (attempt === this.attempt)
              EventBus.emit(EventKeys.WORLD_SNAPSHOT, frame);
          },
          chat: (message) => {
            if (attempt !== this.attempt) return;
            this.receiveChat(message);
          },

          chatError: (code) => {
            if (attempt !== this.attempt) return;
            this.receiveChatError(code);
          },
        },
        abort.signal,
      );

      if (attempt !== this.attempt) {
        connection.leave();
        return;
      }

      this.connection = connection;
    } catch (error) {
      if (attempt !== this.attempt) return;

      this.finish(
        error instanceof Error && error.name === "Error" && error.message
          ? error.message
          : "Unable to connect to the room. Try again.",
      );
    } finally {
      if (session !== authService.authState)
        EventBus.emit(EventKeys.AUTH_STATE_CHANGED, authService.authState);
      if (this.connectAbort === abort) this.connectAbort = undefined;
    }
  }

  public setReady(ready: boolean): boolean {
    if (
      !this.canSetReady ||
      this.localReady === ready ||
      !this.connection?.setReady(ready)
    )
      return false;
    this.pendingReady = ready;
    return true;
  }

  public sendFrame(frame: Controls | Snapshot): boolean {
    return this.connection?.sendFrame(frame) ?? false;
  }

  public sendChat(text: string): boolean {
    if (this.state.status !== "connected" || !this.connection) return false;
    return this.connection.send(text);
  }

  public leave(): void {
    if (this.state.status !== "idle") this.finish();
  }

  private finish(message?: string): void {
    this.attempt++;
    window.removeEventListener("pagehide", this.onPageHide);
    this.connectAbort?.abort();
    this.connectAbort = undefined;

    const connection = this.connection;
    this.connection = undefined;
    connection?.leave();

    this.lastReceivedChatId = 0;
    this.acknowledgedRunId = undefined;
    if (
      this.chatState.messages.length ||
      this.chatState.error ||
      this.chatState.peerMuted
    )
      this.setChatState({ messages: [], peerMuted: false });
    this.setState(
      message === undefined ? { status: "idle" } : { status: "error", message },
    );
  }

  private receiveChat(message: RoomChatMessage): void {
    if (this.state.status !== "connected") return;

    if (message.id <= this.lastReceivedChatId) return;
    // Muted messages must stay discarded if replayed after unmuting.
    this.lastReceivedChatId = message.id;

    const { messages, error, peerMuted } = this.chatState;
    const isLocal = message.sender === this.state.room.role;
    if (peerMuted && !isLocal) return;

    this.setChatState({
      messages: [...messages, message].slice(-CHAT_HISTORY_LIMIT),
      error: isLocal ? undefined : error,
      peerMuted,
    });
  }

  private receiveChatError(code: RoomChatError): void {
    if (this.state.status !== "connected") return;
    this.setChatState({ ...this.chatState, error: code });
  }

  public setPeerMuted(muted: boolean): void {
    if (
      this.state.status !== "connected" ||
      (muted && this.state.room.players < 2) ||
      this.chatState.peerMuted === muted
    )
      return;

    this.setChatState({
      ...this.chatState,
      peerMuted: muted,
    });
  }

  public get localWorldReady(): boolean {
    return (
      this.state.status === "connected" &&
      !!this.acknowledgedRunId &&
      this.acknowledgedRunId === this.state.room.runId
    );
  }

  public acknowledgeWorldReady(runId: string): boolean {
    if (
      this.state.status !== "connected" ||
      this.state.room.phase !== "loading" ||
      this.state.room.runId !== runId ||
      this.localWorldReady ||
      !this.connection?.worldReady(runId)
    )
      return false;
    this.acknowledgedRunId = runId;
    EventBus.emit(EventKeys.MULTIPLAYER_STATE_CHANGED, this.state);
    return true;
  }
}

export const multiplayerController = new MultiplayerController();
