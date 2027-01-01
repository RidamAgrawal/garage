import Phaser from "phaser";
import { ROLES } from "../../rooms/protocol";
import { AVATARS } from "@/constants/AssetKeys";
import { SceneKeys } from "@/constants/SceneKeys";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { Panel } from "@/ui/primitives/Panel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AssetsTextInput } from "@/ui/primitives/AssetsTextInput";
import { UITheme } from "@/ui/core/UITheme";
import { ChatPanel } from "@/ui/components/ChatPanel";
import { RoomChatController } from "@/ui/controllers/RoomChatController";
import { INVITE_CODE_PATTERN } from "@/services/RoomService";
import { EventBus } from "@/events/EventBus";
import { EventKeys } from "@/constants/EventKeys";
import {
  multiplayerController,
  type MultiplayerState,
} from "@/ui/controllers/MultiplayerController";

const CONTROL_SCALE = 1.5;
const RIBBON_HEIGHT = 64 * CONTROL_SCALE;
const CLOSE_SIZE = 44 * CONTROL_SCALE;

const INNER_WIDTH = 724;
const INNER_HEIGHT = 824;

const INNER_HORIZONTAL_PADDING = 18;
const INNER_VERTICAL_PADDING = 24;
const WOOD_TABLE_WIDTH = INNER_WIDTH + 2 * INNER_HORIZONTAL_PADDING;
const WOOD_TABLE_HEIGHT = INNER_HEIGHT + 2 * INNER_VERTICAL_PADDING;
// The tiled woodTable artwork leaves 44 units per side and 40 above/below.
const PANEL_WIDTH = WOOD_TABLE_WIDTH + 88;
const PANEL_HEIGHT = WOOD_TABLE_HEIGHT + 80;

// All positions are local to the centered, scaled dialog.
const RIBBON_WIDTH = INNER_WIDTH - CLOSE_SIZE;
const RIBBON_X = -CLOSE_SIZE / 2;
const CLOSE_X = (INNER_WIDTH - CLOSE_SIZE) / 2;
const HEADER_Y = -INNER_HEIGHT / 2 + RIBBON_HEIGHT / 2;
const FEEDBACK_Y = 280;

const ACTION_WIDTH = 400;
const ACTION_HEIGHT = 84;

const INVITE_WIDTH = 390;
const INVITE_HEIGHT = 84;

const JOIN_WIDTH = 210;
const CONTROL_GAP = 22;
const CHAT_GAP = 24;

export class LobbyScene extends Phaser.Scene {
  constructor() {
    super({ key: SceneKeys.LOBBY });
  }

  create(): void {
    // Phaser queues scene changes, so a close and a start can arrive in the same frame.
    let destination: SceneKeys.GAME | SceneKeys.MAIN_MENU | undefined;
    const closeLobby = () => {
      if (destination) return;
      destination = SceneKeys.MAIN_MENU;
      multiplayerController.leave();
      this.scene.resume(SceneKeys.MAIN_MENU);
      this.scene.stop();
    };
    const backdrop = this.add
      .rectangle(0, 0, 1, 1, 0x000000, 0.6)
      .setOrigin(0)
      .setInteractive();
    const panel = new AssetPanel(this, 0, 0, {
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    const header = new RibbonHeader(this, RIBBON_X, HEADER_Y, {
      width: RIBBON_WIDTH / CONTROL_SCALE,
      text: "MULTIPLAYER",
    }).setScale(CONTROL_SCALE);
    const close = new AssetButton(this, CLOSE_X, HEADER_Y, {
      label: "",
      width: CLOSE_SIZE,
      height: CLOSE_SIZE,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36 * CONTROL_SCALE,
    }).on("click", closeLobby);

    const text = (y: number, value: string, fontSize = 26) =>
      this.add
        .text(0, y, value, {
          fontFamily: UITheme.fonts.body,
          fontSize,
          fontStyle: "bold",
          color: "#fff2cb",
          align: "center",
          wordWrap: { width: INNER_WIDTH - 40 },
          shadow: { offsetY: 2, color: "#302319", fill: true },
        })
        .setOrigin(0.5);
    const description = text(-235, "Explore together with up to 4 friends");
    const separator = text(-32, "—   OR   —", 22);
    const joinLabel = text(40, "JOIN BY CODE");
    const feedback = text(FEEDBACK_Y, "", 24);

    const createButton = new AssetButton(this, 0, -130, {
      label: "CREATE ROOM",
      width: ACTION_WIDTH,
      height: ACTION_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      textStyles: { fontSize: 30 },
    });

    const inviteX = -(JOIN_WIDTH + CONTROL_GAP) / 2;
    const joinX = (INVITE_WIDTH + CONTROL_GAP) / 2;
    const inviteInput = new AssetsTextInput(this, inviteX, 125, {
      width: INVITE_WIDTH,
      height: INVITE_HEIGHT,
      textureKey: "SpecialPaper_sum",
      placeholder: "Invite code",
      type: "text",
      fontSize: 28,
      maxLength: 16,
    });
    const joinButton = new AssetButton(this, joinX, 125, {
      label: "JOIN",
      width: JOIN_WIDTH,
      height: INVITE_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      textStyles: { fontSize: 28 },
    });

    const handleJoin = () => {
      const code = inviteInput.value.trim().toUpperCase();

      if (!code) {
        feedback.setText("Enter an invite code.");
        return;
      }

      if (!INVITE_CODE_PATTERN.test(code)) {
        feedback.setText("Enter a valid eight-character code.");
        return;
      }

      inviteInput.setValue(code);
      inviteInput.blur();

      void multiplayerController.connect(code);
    };

    createButton.on("click", () => {
      inviteInput.blur();
      void multiplayerController.connect();
    });

    joinButton.on("click", handleJoin);

    inviteInput.on("submit", handleJoin);

    inviteInput.on("change", () => {
      feedback.setText("");
    });

    const form = [
      description,
      createButton,
      separator,
      joinLabel,
      inviteInput,
      joinButton,
    ];
    const code = text(-218, "", 48);
    const count = text(208, "", 26);
    const readyButton = new AssetButton(this, 0, 280, {
      label: "READY",
      width: ACTION_WIDTH,
      height: ACTION_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      textStyles: { fontSize: 30 },
    });
    const startButton = new AssetButton(this, 165, 280, {
      label: "START GAME",
      width: 300,
      height: ACTION_HEIGHT,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      textStyles: { fontSize: 30 },
    });
    const removeButtons = ROLES.slice(1).map(
      () =>
        new AssetButton(this, 240, 0, {
          label: "REMOVE",
          width: 152,
          height: 50,
          textureKey: "Button_Blue_3Slides",
          mode: "three-slice",
          textStyles: { fontSize: 21 },
          disabled: true,
        }),
    );
    let confirmSeatId: string | undefined;
    let confirmation: Phaser.Time.TimerEvent | undefined;
    const cancelRemoval = () => {
      confirmation?.remove();
      confirmation = undefined;
      confirmSeatId = undefined;
      for (const button of removeButtons) button.setProps({ label: "REMOVE" });
    };
    const lockActions = () => {
      if (confirmSeatId) cancelRemoval();
      for (const button of removeButtons) button.setProps({ disabled: true });
      readyButton.setProps({ disabled: true });
      startButton.setProps({ disabled: true });
    };
    removeButtons.forEach((removeButton, index) =>
      removeButton.on("click", () => {
        const state = multiplayerController.currentState;
        if (
          destination ||
          state.status !== "connected" ||
          !multiplayerController.canRemoveGuest
        )
          return;
        const guestSeatId = state.room.guestSeatIds?.[index];
        if (!guestSeatId) return;
        if (confirmSeatId === guestSeatId) {
          if (multiplayerController.removeGuest(guestSeatId)) lockActions();
          else cancelRemoval();
          return;
        }
        cancelRemoval();
        confirmSeatId = guestSeatId;
        removeButton.setProps({ label: "CONFIRM?" });
        confirmation = this.time.delayedCall(3000, cancelRemoval);
      }),
    );
    readyButton.on("click", () => {
      if (multiplayerController.setReady(!multiplayerController.localReady))
        lockActions();
    });
    startButton.on("click", () => {
      if (multiplayerController.startGame()) lockActions();
    });
    const rows = ROLES.map((_, index) => {
      const y = -135 + index * 70;
      const row = new Panel(this, 0, y, {
        width: INNER_WIDTH - 48,
        height: 66,
        backgroundColor: UITheme.colors.ink,
        backgroundAlpha: 0.76,
        borderColor: UITheme.colors.parchment,
        borderWidth: 2,
        borderRadius: 8,
      });
      const avatar = this.add.image(-294, 0, AVATARS[0].key);
      const empty = text(0, "?", 48).setX(-294);
      const role = text(-13, "", 19)
        .setOrigin(0, 0.5)
        .setX(-248)
        .setColor("#ffd96a");
      const name = text(12, "", 23).setOrigin(0, 0.5).setX(-248);
      const status = text(0, "", 20).setOrigin(1, 0.5).setX(300);
      row.add([avatar, empty, role, name, status]);
      if (index) row.add(removeButtons[index - 1]);
      return { row, avatar, empty, role, name, status };
    });
    const roster = this.add.container(0, 0, [
      text(-272, "INVITE CODE", 22),
      code,
      ...rows.map(({ row }) => row),
      count,
    ]);
    const dialog = this.add.container(0, 0, [
      panel,
      header,
      close,
      ...form,
      roster,
      readyButton,
      startButton,
      feedback,
    ]);

    const chatPanel = new ChatPanel(this, 0, 0, {
      width: 640,
      height: 360,
      messages: [],
      disabled: true,
    });
    chatPanel.setVisible(false);
    const chatController = new RoomChatController(chatPanel);

    const layout = () => {
      const { width, height } = this.scale;
      backdrop.setSize(width, height);
      backdrop.input!.hitArea.setSize(width, height);
      const beside = chatPanel.visible && width >= height;
      const below = chatPanel.visible && !beside;
      const chatScale = below ? WOOD_TABLE_WIDTH / chatPanel.width : 1;
      const extraWidth = beside ? chatPanel.width + CHAT_GAP : 0;
      const extraHeight = below ? chatPanel.height * chatScale + CHAT_GAP : 0;
      const scale = Math.min(
        width / (PANEL_WIDTH + extraWidth),
        height / (PANEL_HEIGHT + extraHeight),
      );
      dialog
        .setPosition(
          (width - extraWidth * scale) / 2,
          (height - extraHeight * scale) / 2,
        )
        .setScale(scale);
      chatPanel
        .setPosition(
          width / 2 + (beside ? ((PANEL_WIDTH + CHAT_GAP) * scale) / 2 : 0),
          height / 2 + (below ? ((PANEL_HEIGHT + CHAT_GAP) * scale) / 2 : 0),
        )
        .setScale(scale * chatScale);
    };
    layout();
    this.scale.on("resize", layout);
    this.input.keyboard?.on("keydown-ESC", closeLobby);

    const renderState = (state: MultiplayerState) => {
      if (destination) return;
      const connected = state.status === "connected";
      const ids = connected ? state.room.guestSeatIds : undefined;
      if (confirmSeatId && !ids?.includes(confirmSeatId)) cancelRemoval();
      removeButtons.forEach((button, i) => {
        button.setVisible(!!ids?.[i]);
        button.setProps({
          disabled: !multiplayerController.canRemoveGuest || !ids?.[i],
          label:
            confirmSeatId && ids?.[i] === confirmSeatId ? "CONFIRM?" : "REMOVE",
        });
      });
      if (connected && state.room.phase === "loading") {
        destination = SceneKeys.GAME;
        chatPanel.setProps({ disabled: true });
        this.scene.stop(SceneKeys.MAIN_MENU);
        this.scene.start(SceneKeys.GAME, {
          mapType: "infinite",
          seed: state.room.seed,
          roomId: state.room.roomId,
          runId: state.room.runId,
          role: state.room.role,
          spawns: state.room.spawns,
        });
        return;
      }
      if (chatPanel.visible !== connected) {
        chatPanel.setVisible(connected);
        chatPanel.setProps({ disabled: !connected });
        if (!connected) {
          chatPanel.blur();
          chatPanel.clearDraft();
          chatPanel.setProps({ messages: [], feedback: "" });
        }
        layout();
      }
      const disabled = state.status === "connecting" || connected;
      for (const item of form) item.setVisible(!connected);
      roster.setVisible(connected);
      const showStart =
        connected && state.room.role === "host" && state.room.players >= 2;
      startButton.setVisible(showStart);
      startButton.setProps({ disabled: !multiplayerController.canStartGame });
      readyButton.setVisible(connected).setX(showStart ? -165 : 0);
      readyButton.setProps({
        width: showStart ? 300 : ACTION_WIDTH,
        label: multiplayerController.localReady ? "UNREADY" : "READY",
        disabled: !multiplayerController.canSetReady,
      });
      feedback.setY(connected ? 355 : FEEDBACK_Y);
      createButton.setProps({ disabled });
      joinButton.setProps({ disabled });
      inviteInput.setProps({ disabled });

      switch (state.status) {
        case "idle":
          feedback.setText("");
          break;
        case "connecting":
          feedback.setText("Connecting...");
          break;
        case "error":
          feedback.setText(state.message);
          break;
        case "connected": {
          const { room } = state;
          code.setText(room.code);
          const readyCount = room.roster.filter(
            (player) => player.ready,
          ).length;
          count.setText(
            `Players: ${room.players}/${ROLES.length}     Ready: ${readyCount}/${room.players}`,
          );
          feedback.setText(
            room.role !== "host" && readyCount === room.players
              ? "Waiting for host to start..."
              : `Seed: ${room.seed}`,
          );
          rows.forEach(({ avatar, empty, role, name, status }, index) => {
            const player = room.roster[index];
            empty.setVisible(!player);
            avatar.setVisible(!!player);
            status.setVisible(!!player);
            if (player) {
              status.setX(ids?.[index - 1] ? 144 : 300);
              status.setText(player.ready ? "READY" : "NOT READY");
              status.setColor(player.ready ? "#8be28b" : "#ffd96a");
              avatar
                .setTexture(AVATARS[player.avatarId - 1].key)
                .setDisplaySize(58, 58);
            }
            const you = player?.role === room.role ? " (You)" : "";
            const seat = player?.role;
            role.setText(
              seat
                ? (seat === "host"
                    ? "HOST"
                    : seat === "guest"
                      ? "GUEST"
                      : "GUEST " + seat.slice(-1)) + you
                : "OPEN",
            );
            role.setColor(
              seat
                ? ["#86dafa", "#ff9586", "#dbadff", "#ffd96a", "#cacbd4"][
                    ROLES.indexOf(seat)
                  ]
                : "#cabda7",
            );
            name.setText(
              player?.username ??
                (index === 1
                  ? "Waiting for a friend..."
                  : "Join by invite code"),
            );
            const nameWidth = ids?.[index - 1] ? 248 : 390;
            name.setScale(Math.min(1, nameWidth / name.width));
          });
          break;
        }
      }
    };

    EventBus.on(EventKeys.MULTIPLAYER_STATE_CHANGED, renderState);
    renderState(multiplayerController.currentState);
    this.events.once("shutdown", () => {
      confirmation?.remove();
      this.scale.off("resize", layout);
      this.input.keyboard?.off("keydown-ESC", closeLobby);
      EventBus.off(EventKeys.MULTIPLAYER_STATE_CHANGED, renderState);
      chatController.destroy();
      if (destination !== SceneKeys.GAME) multiplayerController.leave();
    });
  }
}
