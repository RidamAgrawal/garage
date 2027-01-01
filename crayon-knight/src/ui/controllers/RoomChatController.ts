import { EventKeys } from "@/constants/EventKeys";
import { EventBus } from "@/events/EventBus";
import type { ChatPanel } from "@/ui/components/ChatPanel";
import {
  multiplayerController,
  type MultiplayerChatState,
  type MultiplayerState,
} from "@/ui/controllers/MultiplayerController";

export class RoomChatController {
  constructor(private panel: ChatPanel) {
    panel.on("send", this.send);
    panel.on("toggleMute", this.toggleMute);
    EventBus.on(EventKeys.MULTIPLAYER_STATE_CHANGED, this.updateAvailability);
    EventBus.on(EventKeys.MULTIPLAYER_CHAT_CHANGED, this.render);
    this.updateAvailability(multiplayerController.currentState);
    this.render(multiplayerController.currentChat);
  }

  destroy(): void {
    this.panel.off("send", this.send);
    this.panel.off("toggleMute", this.toggleMute);
    EventBus.off(EventKeys.MULTIPLAYER_STATE_CHANGED, this.updateAvailability);
    EventBus.off(EventKeys.MULTIPLAYER_CHAT_CHANGED, this.render);
  }

  private send = (text: string): void => {
    if (multiplayerController.sendChat(text)) this.panel.clearDraft();
    else this.panel.setProps({ feedback: "Message not sent. Try again." });
  };

  private render = (chat: MultiplayerChatState): void => {
    const state = multiplayerController.currentState;
    if (state.status !== "connected") return;
    this.panel.setProps({
      messages: chat.messages.map((msg) => {
        const isLocal = msg.sender === state.room.role;
        return {
          ...msg,
          isLocal,
          sender: isLocal
            ? "You"
            : msg.sender === "host"
              ? "Host"
              : msg.sender === "guest"
                ? "Guest"
                : `Guest ${msg.sender.slice(-1)}`,
        };
      }),
      feedback:
        chat.error === "rate_limited"
          ? "Slow down. Try again shortly."
          : chat.error === "invalid_message"
            ? "Enter 1–200 characters."
            : "",
      peerMuted: chat.peerMuted,
    });
  };

  private updateAvailability = (state: MultiplayerState): void => {
    this.panel.setProps({
      canMute: state.status === "connected" && state.room.players >= 2,
    });
  };

  private toggleMute = (): void => {
    multiplayerController.setPeerMuted(
      !multiplayerController.currentChat.peerMuted,
    );
  };
}
