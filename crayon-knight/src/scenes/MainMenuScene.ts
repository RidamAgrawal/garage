import Phaser from "phaser";
import { SceneKeys } from "@/constants/SceneKeys";
import { EventKeys } from "@/constants/EventKeys";
import { EventBus } from "@/events/EventBus";
import { AuthController } from "@/ui/controllers/AuthController";
import { UITheme } from "@/ui/core/UITheme";
import { CURSORS } from "@/ui/Cursors";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { GameConfig } from "@/config/GameConfig";
import { ProfileController } from "@/ui/controllers/ProfileController";
import { multiplayerController } from "@/ui/controllers/MultiplayerController";

const PANEL_WIDTH = 720;
const PANEL_HEIGHT = 416;
const MENU_BUTTON_WIDTH = 320;
const MENU_BUTTON_HEIGHT = 64;
const MENU_BUTTON_GAP = 8;
const MENU_BUTTON_STEP = MENU_BUTTON_HEIGHT + MENU_BUTTON_GAP;
const HEADER_WIDTH = 400;
const HEADER_SCALE = 2;
const HEADER_Y_OFFSET = -220;
const LOGO_Y_OFFSET = -236;

/**
 * Main Menu Scene
 * Title screen jahan se user game start karta hai.
 */
export class MainMenuScene extends Phaser.Scene {
  private isDebug = Boolean(
    GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug,
  );

  constructor() {
    super({ key: SceneKeys.MAIN_MENU });
  }

  create() {
    const { width, height } = this.cameras.main;

    const auth = new AuthController();
    let pendingProfile: ProfileController | undefined;
    const centreX = width / 2;
    const centreY = height / 2;

    // Background
    this.cameras.main.setBackgroundColor("#47aba9");
    const background = this.tiledBackground("Carved_9Slides");

    // title
    const ribbon = new RibbonHeader(this, centreX, centreY + HEADER_Y_OFFSET, {
      width: HEADER_WIDTH,
      text: "",
    }).setScale(HEADER_SCALE);

    const logo = this.add.image(
      centreX,
      centreY + LOGO_Y_OFFSET,
      "logoWordmark",
    );

    const panel = new AssetPanel(this, centreX, centreY, {
      height: PANEL_HEIGHT,
      textureKey: "woodTable",
      width: PANEL_WIDTH,
      frameMode: "tile-nine",
    });

    const menuButton = (label: string, offset: number) =>
      new AssetButton(this, centreX, centreY + offset, {
        label,
        height: MENU_BUTTON_HEIGHT,
        width: MENU_BUTTON_WIDTH,
        textureKey: "Button_Blue_3Slides",
        mode: "three-slice",
        interactiveProps: { cursor: CURSORS.hand },
      });
    const newGame = menuButton("NEW GAME", -1.5 * MENU_BUTTON_STEP).on(
      "click",
      () => {
        if (auth.isLoading || auth.authState.status === "checking") {
          return;
        }
        cancelProfileCheck();
        // Phaser retains the previous scene data unless a new object is passed.
        this.scene.start(SceneKeys.GAME, {});
      },
    );
    const multiplayer = menuButton("MULTIPLAYER", -0.5 * MENU_BUTTON_STEP).on(
      "click",
      async () => {
        if (pendingProfile || auth.isLoading) return;
        if (auth.authState.status === "checking") return;
        if (this.scene.isActive(SceneKeys.LOBBY)) return;

        feedback.setText("");
        if (auth.authState.status === "guest") {
          this.scene.launch(SceneKeys.AUTH);
          this.scene.pause();
          return;
        }
        if (auth.authState.status === "unavailable") {
          checkSession();
          return;
        }
        const check = new ProfileController();
        pendingProfile = check;
        syncAuth();
        try {
          await check.load();
          if (
            pendingProfile !== check ||
            !this.scene.isActive() ||
            auth.isLoading
          ) {
            return;
          }
          if (check.accountChanged) {
            feedback.setText("Session changed. Try again.");
            return;
          }
          if (!check.ready) {
            feedback.setText(check.message || "Unable to load profile.");
            return;
          }

          const destination = check.username
            ? SceneKeys.LOBBY
            : SceneKeys.PROFILE;
          this.scene.launch(destination);
          this.scene.pause();
        } catch {
          if (pendingProfile === check && this.scene.isActive()) {
            feedback.setText("Unable to load profile. Try again.");
          }
        } finally {
          if (pendingProfile === check) cancelProfileCheck();
        }
      },
    );
    const account = menuButton("CHECKING", 0.5 * MENU_BUTTON_STEP);
    const profile = menuButton("PROFILE", 0.5 * MENU_BUTTON_STEP);

    profile.setX(centreX - 92).setVisible(false);

    profile.setProps({
      width: 168,
      disabled: true,
    });

    profile.on("click", () => {
      if (auth.isLoading || auth.authState.status !== "authenticated") {
        return;
      }

      if (this.scene.isActive(SceneKeys.PROFILE)) return;

      cancelProfileCheck();
      this.scene.launch(SceneKeys.PROFILE);
      this.scene.pause();
    });
    const labels = {
      checking: "CHECKING",
      guest: "SIGN IN",
      authenticated: "SIGN OUT",
      unavailable: "RETRY",
    };
    const syncAuth = () => {
      const { status } = auth.authState;

      const lan = import.meta.env.MODE === "lan";
      const signedIn = status === "authenticated" && !lan;

      profile.setVisible(signedIn);

      profile.setProps({
        disabled: !signedIn || auth.isLoading,
      });

      account.setX(centreX + (signedIn ? 92 : 0));

      account.setProps({
        width: signedIn ? 168 : MENU_BUTTON_WIDTH,
        label: lan
          ? "LAN TEST"
          : auth.isLoading
            ? labels.checking
            : labels[status],
        disabled: lan || auth.isLoading || status === "checking",
      });

      multiplayer.setProps({
        label: pendingProfile ? "CHECKING" : "MULTIPLAYER",
        disabled:
          auth.isLoading || status === "checking" || Boolean(pendingProfile),
      });
      if (status === "unavailable" && !auth.isLoading) {
        feedback.setText("Session unavailable. Try again.");
      }
    };
    const cancelProfileCheck = () => {
      pendingProfile = undefined;
      syncAuth();
    };
    const checkSession = () => {
      void auth.restoreSession();
      syncAuth();
    };
    account.on("click", () => {
      if (auth.isLoading) return;
      feedback.setText("");
      switch (auth.authState.status) {
        case "guest":
          this.scene.launch(SceneKeys.AUTH);
          this.scene.pause();
          break;
        case "authenticated":
          void auth.logout();
          cancelProfileCheck();
          account.setProps({ label: "SIGNING OUT" });
          break;
        case "unavailable":
          checkSession();
          break;
      }
    });
    const options = menuButton("OPTIONS", 1.5 * MENU_BUTTON_STEP).on(
      "click",
      () => {
        if (this.scene.isActive(SceneKeys.OPTIONS)) return;

        cancelProfileCheck();
        this.scene.launch(SceneKeys.OPTIONS, {
          callerKey: SceneKeys.MAIN_MENU,
        });
      },
    );

    const menu = this.add.container(0, 0, [
      panel,
      ribbon,
      logo,
      newGame,
      multiplayer,
      account,
      profile,
      options,
    ]);
    for (const [label, path, offset] of [
      ["About", "/about", -140],
      ["Privacy Policy", "/privacy", -26],
      ["Data Deletion", "/data-deletion", 128],
    ] as const) {
      const link = this.add
        .text(centreX + offset, centreY + 220, label, {
          fontFamily: UITheme.fonts.body,
          fontSize: 18,
          fontStyle: "bold",
          color: "#302319",
          padding: { x: 8, y: 10 },
        })
        .setOrigin(0.5)
        .setInteractive({ cursor: CURSORS.hand })
        .on("pointerover", () => link.setColor("#15546a"))
        .on("pointerout", () => link.setColor("#302319"))
        .on("pointerup", () => window.location.assign(path));
      menu.add(link);
    }

    const noticeY = options.y + MENU_BUTTON_HEIGHT / 2 + MENU_BUTTON_GAP;
    const feedback = this.add
      .text(centreX, noticeY, auth.consumeOAuthNotice(), {
        fontFamily: UITheme.fonts.body,
        fontSize: 18,
        fontStyle: "bold",
        color: "#fff2cb",
        shadow: { offsetY: 2, color: "#302319", fill: true },
      })
      .setOrigin(0.5);
    menu.add(feedback);
    const room = multiplayerController.currentState;
    if (room.status === "error") {
      feedback.setText(room.message);
      multiplayerController.leave();
    }
    EventBus.on(EventKeys.AUTH_STATE_CHANGED, syncAuth);
    checkSession();

    const layout = () => {
      const { width, height } = this.scale;
      menu.setPosition(width / 2 - centreX, height / 2 - centreY);
      background(width, height);
    };
    layout();
    this.scale.on("resize", layout);
    this.events.once("shutdown", () => {
      pendingProfile = undefined;
      this.scale.off("resize", layout);
      EventBus.off(EventKeys.AUTH_STATE_CHANGED, syncAuth);
    });

    if (this.isDebug) {
      const bounds = this.add.graphics().setDepth(1000);
      bounds.lineStyle(2, 0x00ff00, 1);
      bounds.strokeRect(
        centreX - (PANEL_WIDTH - 88) / 2,
        centreY - (PANEL_HEIGHT - 80) / 2,
        PANEL_WIDTH - 88,
        PANEL_HEIGHT - 80,
      );
      for (const [index, object] of [
        panel,
        ribbon,
        logo,
        newGame,
        account,
        options,
      ].entries()) {
        const rect = object.getBounds();
        bounds.lineStyle(
          2,
          [0xff00ff, 0x00ffff, 0xffff00, 0xff8800, 0x0088ff, 0xff0000][index],
          1,
        );
        bounds.strokeRect(rect.x, rect.y, rect.width, rect.height);
      }
      menu.add(bounds);
    }
  }

  private tiledBackground(key: string) {
    const tex = this.textures.get(key);
    const tiles: Phaser.GameObjects.TileSprite[] = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const f = `${r}${c}`;
        if (!tex.has(f)) tex.add(f, 0, 64 * c, 64 * r, 64, 64);
        tiles.push(this.add.tileSprite(0, 0, 64, 64, key, f).setOrigin(0));
      }
    }
    return (width: number, height: number) => {
      const xs = [0, 64, width - 64, width];
      const ys = [0, 64, height - 64, height];
      tiles.forEach((tile, index) => {
        const c = index % 3;
        const r = Math.floor(index / 3);
        tile
          .setPosition(xs[c], ys[r])
          .setSize(xs[c + 1] - xs[c], ys[r + 1] - ys[r]);
      });
    };
  }
}
