import Phaser from "phaser";
import { GameConfig } from "@/config/GameConfig";
import { SceneKeys } from "@/constants/SceneKeys";
import { ProfileController } from "@/ui/controllers/ProfileController";
import { UITheme } from "@/ui/core/UITheme";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetsTextInput } from "@/ui/primitives/AssetsTextInput";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { AVATARS } from "@/constants/AssetKeys";
import { IconSlot } from "@/ui/primitives/IconSlot";

const GRID_COLUMNS = 5;
const GRID_ROWS = Math.ceil(AVATARS.length / GRID_COLUMNS);
const VISIBLE_ROWS = Math.min(3, GRID_ROWS);
const MAX_SCROLL_ROW = GRID_ROWS - VISIBLE_ROWS;
const SLOT_SIZE = 128;
const GAP = 12;
const SLOT_STEP = SLOT_SIZE + GAP;
const GRID_WIDTH = GRID_COLUMNS * SLOT_STEP - GAP;
const GRID_HEIGHT = VISIBLE_ROWS * SLOT_STEP - GAP;
const TRACK_WIDTH = 24;
const THUMB_STEP = GRID_HEIGHT / GRID_ROWS;
const THUMB_HEIGHT = THUMB_STEP * VISIBLE_ROWS;

// Scale the menu controls with the larger avatar artwork.
const CONTROL_SCALE = 1.5;
const RIBBON_HEIGHT = 64 * CONTROL_SCALE;
const CLOSE_SIZE = 44 * CONTROL_SCALE;
const PREVIEW_SIZE = SLOT_SIZE;
const INPUT_HEIGHT = 48 * CONTROL_SCALE;
const LABEL_HEIGHT = 24 * CONTROL_SCALE;
const PROFILE_HEIGHT = Math.max(PREVIEW_SIZE, LABEL_HEIGHT + INPUT_HEIGHT);
const FEEDBACK_HEIGHT = 40 * CONTROL_SCALE;
const BUTTON_WIDTH = 240 * CONTROL_SCALE;
const BUTTON_HEIGHT = 56 * CONTROL_SCALE;

const INNER_WIDTH = GRID_WIDTH + GAP + TRACK_WIDTH;
const INNER_HEIGHT =
  RIBBON_HEIGHT +
  PROFILE_HEIGHT +
  GRID_HEIGHT +
  FEEDBACK_HEIGHT +
  BUTTON_HEIGHT +
  4 * GAP;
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
const PROFILE_Y = HEADER_Y + RIBBON_HEIGHT / 2 + GAP + PROFILE_HEIGHT / 2;
const INPUT_WIDTH = INNER_WIDTH - PREVIEW_SIZE - GAP;
const GRID_TOP = PROFILE_Y + PROFILE_HEIGHT / 2 + GAP;
const GRID_Y = GRID_TOP + GRID_HEIGHT / 2;
const TRACK_X = (INNER_WIDTH - TRACK_WIDTH) / 2;
const FEEDBACK_Y = GRID_TOP + GRID_HEIGHT + GAP + FEEDBACK_HEIGHT / 2;
const BUTTON_Y = INNER_HEIGHT / 2 - BUTTON_HEIGHT / 2;

export class ProfileScene extends Phaser.Scene {
  private controller!: ProfileController;
  private formContainer!: Phaser.GameObjects.Container;
  private feedback!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: SceneKeys.PROFILE });
  }

  create(): void {
    this.controller = new ProfileController();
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
      text: "PROFILE",
    }).setScale(CONTROL_SCALE);
    const close = new AssetButton(this, CLOSE_X, HEADER_Y, {
      label: "",
      width: CLOSE_SIZE,
      height: CLOSE_SIZE,
      noBackground: true,
      iconKey: "closeIcon",
      iconSize: 36 * CONTROL_SCALE,
    }).on("click", this.close, this);
    this.formContainer = this.add.container();
    this.feedback = this.add
      .text(0, FEEDBACK_Y, "", {
        fontFamily: UITheme.fonts.body,
        fontSize: 16 * CONTROL_SCALE,
        fontStyle: "bold",
        color: "#fff2cb",
        align: "center",
        wordWrap: { width: INNER_WIDTH },
        shadow: { offsetY: 2, color: "#302319", fill: true },
      })
      .setOrigin(0.5);
    const dialog = this.add.container(0, 0, [
      panel,
      header,
      close,
      this.formContainer,
      this.feedback,
    ]);

    const layout = () => {
      const { width, height } = this.scale;
      backdrop.setSize(width, height);
      backdrop.input!.hitArea.setSize(width, height);
      dialog
        .setPosition(width / 2, height / 2)
        .setScale(Math.min(width / PANEL_WIDTH, height / PANEL_HEIGHT));
    };
    layout();
    this.scale.on("resize", layout);
    this.input.keyboard?.on("keydown-ESC", this.close, this);
    this.events.once("shutdown", () => {
      this.scale.off("resize", layout);
      this.input.keyboard?.off("keydown-ESC", this.close, this);
    });
    this.renderForm(dialog);
  }

  private close(): void {
    if (this.controller.ready && this.controller.busy) return;

    this.scene.resume(SceneKeys.MAIN_MENU);
    this.scene.stop();
  }

  private get debugBounds() {
    return GameConfig.physics?.arcade?.debug || this.physics?.world?.drawDebug;
  }

  private createAvatarGrid(
    dialog: Phaser.GameObjects.Container,
    select: (id: number) => void,
  ) {
    const c = this.controller;
    const grid = this.add.container(-INNER_WIDTH / 2, GRID_TOP);
    const slots = AVATARS.map(({ key }, i) => {
      const slot = new IconSlot(
        this,
        (i % GRID_COLUMNS) * SLOT_STEP + SLOT_SIZE / 2,
        Math.floor(i / GRID_COLUMNS) * SLOT_STEP + SLOT_SIZE / 2,
        {
          size: SLOT_SIZE,
          iconKey: key,
          iconSize: SLOT_SIZE,
        },
      );
      if (this.debugBounds) {
        slot.add(
          this.add
            .rectangle(0, 0, SLOT_SIZE, SLOT_SIZE)
            .setStrokeStyle(2, 0xff00ff),
        );
      }
      return slot;
    });
    grid.add(slots);
    const track = this.add
      .rectangle(
        TRACK_X,
        GRID_TOP,
        TRACK_WIDTH,
        GRID_HEIGHT,
        UITheme.colors.ink,
      )
      .setOrigin(0.5, 0);
    const thumb = this.add
      .rectangle(
        TRACK_X,
        GRID_TOP,
        TRACK_WIDTH,
        THUMB_HEIGHT,
        UITheme.colors.parchment,
      )
      .setOrigin(0.5, 0)
      .setStrokeStyle(3, UITheme.colors.wood);
    const viewport = this.add
      .zone(0, GRID_Y, INNER_WIDTH, GRID_HEIGHT)
      .setInteractive();
    this.formContainer.add([grid, track, thumb, viewport]);

    let firstRow = -1;
    const scrollTo = (row: number) => {
      const next = Phaser.Math.Clamp(Math.round(row), 0, MAX_SCROLL_ROW);
      if (next === firstRow) return;
      firstRow = next;
      grid.y = GRID_TOP - firstRow * SLOT_STEP;
      thumb.y = GRID_TOP + firstRow * THUMB_STEP;
      slots.forEach((slot, i) => {
        const row = Math.floor(i / GRID_COLUMNS) - firstRow;
        slot.setVisible(row >= 0 && row < VISIBLE_ROWS);
      });
    };
    scrollTo(0);

    // Wait for release so dragging across a slot never selects it.
    let drag:
      | {
          pointer: Phaser.Input.Pointer;
          row: number;
          onTrack: boolean;
          moved: boolean;
        }
      | undefined;
    viewport.on("wheel", (p: Phaser.Input.Pointer) => {
      if (c.ready && !c.busy && !drag) scrollTo(firstRow + Math.sign(p.deltaY));
    });
    viewport.on(
      "pointerdown",
      (p: Phaser.Input.Pointer, x: number, y: number) => {
        if (!c.ready || c.busy || drag) return;
        const onTrack = x >= GRID_WIDTH + GAP / 2;
        const top = thumb.y - GRID_TOP;
        if (onTrack && (y < top || y > top + THUMB_HEIGHT)) {
          scrollTo((y - THUMB_HEIGHT / 2) / THUMB_STEP);
        }
        drag = { pointer: p, row: firstRow, onTrack, moved: false };
      },
    );
    const move = (p: Phaser.Input.Pointer) => {
      if (drag?.pointer !== p || !p.isDown) return;
      if (p.getDistance() > GAP * dialog.scaleY) drag.moved = true;
      const delta = (p.y - p.downY) / dialog.scaleY;
      scrollTo(
        drag.row + (drag.onTrack ? delta / THUMB_STEP : -delta / SLOT_STEP),
      );
    };
    viewport.on(
      "pointerup",
      (p: Phaser.Input.Pointer, x: number, y: number) => {
        if (
          drag?.pointer !== p ||
          drag.onTrack ||
          drag.moved ||
          p.getDistance() > GAP * dialog.scaleY ||
          p.wasCanceled ||
          !c.ready ||
          c.busy
        )
          return;
        if (
          x >= GRID_WIDTH ||
          x % SLOT_STEP >= SLOT_SIZE ||
          y % SLOT_STEP >= SLOT_SIZE
        )
          return;
        const row = firstRow + Math.floor(y / SLOT_STEP);
        const avatar = AVATARS[row * GRID_COLUMNS + Math.floor(x / SLOT_STEP)];
        if (!avatar) return;
        select(avatar.id);
      },
    );
    const release = (p: Phaser.Input.Pointer) => {
      if (drag?.pointer === p) drag = undefined;
    };
    this.input.on("pointermove", move);
    this.input.on("pointerup", release);
    this.input.on("pointerupoutside", release);
    this.events.once("shutdown", () => {
      this.input.off("pointermove", move);
      this.input.off("pointerup", release);
      this.input.off("pointerupoutside", release);
    });

    return { slots, scrollTo };
  }

  private renderForm(dialog: Phaser.GameObjects.Container): void {
    const c = this.controller;
    const form = this.formContainer;

    const input = new AssetsTextInput(
      this,
      (PREVIEW_SIZE + GAP) / 2,
      PROFILE_Y + LABEL_HEIGHT / 2,
      {
        type: "text",
        label: "Username",
        maxLength: 20,
        width: INPUT_WIDTH / CONTROL_SCALE,
        height: INPUT_HEIGHT / CONTROL_SCALE,
        textureKey: "Button_Blue_3Slides",
      },
    ).setScale(CONTROL_SCALE);

    const preview = this.add
      .image((PREVIEW_SIZE - INNER_WIDTH) / 2, PROFILE_Y, AVATARS[0].key)
      .setDisplaySize(PREVIEW_SIZE, PREVIEW_SIZE);

    const action = new AssetButton(this, 0, BUTTON_Y, {
      label: "SAVE",
      width: BUTTON_WIDTH / CONTROL_SCALE,
      height: BUTTON_HEIGHT / CONTROL_SCALE,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
    }).setScale(CONTROL_SCALE);

    form.add([input, preview, action]);
    const { slots, scrollTo } = this.createAvatarGrid(dialog, (id) => {
      c.avatarId = id;
      c.message = "";
      sync();
    });

    if (this.debugBounds) {
      const bounds = this.add.graphics();
      dialog.add(bounds);
      const box = (
        x: number,
        y: number,
        width: number,
        height: number,
        color = 0xff00ff,
      ) => {
        bounds
          .lineStyle(2, color)
          .strokeRect(x - width / 2, y - height / 2, width, height);
      };
      box(0, 0, PANEL_WIDTH, PANEL_HEIGHT, 0xffff00);
      box(0, 0, WOOD_TABLE_WIDTH, WOOD_TABLE_HEIGHT, 0x00ff00);
      box(RIBBON_X, HEADER_Y, RIBBON_WIDTH, RIBBON_HEIGHT);
      box(CLOSE_X, HEADER_Y, CLOSE_SIZE, CLOSE_SIZE);
      box(preview.x, preview.y, PREVIEW_SIZE, PREVIEW_SIZE);
      box(input.x, input.y, INPUT_WIDTH, INPUT_HEIGHT);
      box(
        input.x,
        input.y - (INPUT_HEIGHT + LABEL_HEIGHT) / 2,
        INPUT_WIDTH,
        LABEL_HEIGHT,
      );
      box(TRACK_X, GRID_Y, TRACK_WIDTH, GRID_HEIGHT);
      box(0, FEEDBACK_Y, INNER_WIDTH, FEEDBACK_HEIGHT);
      box(action.x, action.y, BUTTON_WIDTH, BUTTON_HEIGHT);
      box(
        (GRID_WIDTH - INNER_WIDTH) / 2,
        GRID_Y,
        GRID_WIDTH,
        GRID_HEIGHT,
        0x00ffff,
      );
      box(0, 0, INNER_WIDTH, INNER_HEIGHT, 0x00ffff);
    }

    const sync = () => {
      input.setProps({
        disabled: c.busy || !c.ready,
      });

      action.setProps({
        disabled: c.busy,
        label: c.busy ? "WAIT" : c.ready ? "SAVE" : "RETRY",
      });

      preview
        .setTexture(AVATARS[c.avatarId - 1].key)
        .setDisplaySize(PREVIEW_SIZE, PREVIEW_SIZE);

      slots.forEach((slot, i) => {
        const selected = i + 1 === c.avatarId;

        slot.setProps({
          selected,
          rarity: selected ? "epic" : "common",
        });
      });

      this.feedback.setText(c.message);
    };
    const run = async () => {
      if (c.busy) return;

      const loading = !c.ready;

      const task = loading ? c.load() : c.save(input.value);

      sync();

      await task;

      if (c !== this.controller || !this.scene.isActive()) {
        return;
      }

      if (c.accountChanged) {
        this.close();
        return;
      }

      if (loading && c.ready) {
        input.setValue(c.username);
        const selectedRow = Math.floor((c.avatarId - 1) / GRID_COLUMNS);
        scrollTo(selectedRow - VISIBLE_ROWS + 1);
      }

      sync();
    };

    input.on("change", () => this.feedback.setText(""));
    input.on("submit", run);
    action.on("click", run);

    void run();
  }
}
