import Phaser from "phaser";
import { UIComponent } from "@/ui/core/UIComponent";
import { AssetPanel } from "@/ui/primitives/AssetPanel";
import { AssetButton } from "@/ui/primitives/AssetButton";
import { AssetsTextInput } from "@/ui/primitives/AssetsTextInput";
import { Panel } from "@/ui/primitives/Panel";
import { RibbonHeader } from "@/ui/primitives/RibbonHeader";
import { UITheme } from "@/ui/core/UITheme";

const PADDING_X = 40;
const SEND_WIDTH = 140;
const CONTROL_GAP = 12;
const RIBBON_WIDTH = 280;
const MESSAGE_LIMIT = 200;

// Phaser's advanced wrap can split a surrogate pair inside a long word.
function fitText(
  label: Phaser.GameObjects.Text,
  value: string,
  width: number,
  maxLines: number,
) {
  const fits = (text: string) => label.context.measureText(text).width <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/u)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    if (fits(word)) {
      line = word;
      continue;
    }
    line = "";
    for (const char of word) {
      if (!fits(line + char)) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    const last = [...lines[maxLines - 1]];
    while (last.length && !fits(last.join("") + "…")) last.pop();
    lines[maxLines - 1] = last.join("") + "…";
  }
  label.setText(lines);
}

export type ChatPanelMessage = {
  readonly id: number;
  readonly sender: string;
  readonly text: string;
  readonly isLocal: boolean;
};

export interface ChatPanelProps {
  width: number;
  height: number;
  messages: readonly ChatPanelMessage[];
  disabled?: boolean;
  feedback?: string;
  peerMuted?: boolean;
  canMute?: boolean;
}

export interface ChatPanelEvents {
  send: (text: string) => void;
  cancel: () => void;
  focus: () => void;
  blur: () => void;
  toggleMute: () => void;
}

export class ChatPanel extends UIComponent<ChatPanelProps, ChatPanelEvents> {
  private background?: AssetPanel;
  private readonly header: RibbonHeader;
  private readonly contentPanel: Panel;
  private readonly messageContainer: Phaser.GameObjects.Container;
  private readonly inputField: AssetsTextInput;
  private readonly sendButton: AssetButton;
  private readonly muteButton: AssetButton;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: ChatPanelProps,
  ) {
    super(scene, x, y, props);

    this.header = new RibbonHeader(scene, 0, 0, {
      width: RIBBON_WIDTH,
      text: "ROOM CHAT",
    });
    const { contentWidth, inputWidth, height } = this.dimensions();
    this.contentPanel = new Panel(scene, 0, 16, {
      width: contentWidth + 24,
      height: height - 88,
      backgroundColor: UITheme.colors.ink,
      backgroundAlpha: 0.82,
      borderColor: UITheme.colors.wood,
      borderWidth: 2,
      borderRadius: 10,
    });
    this.messageContainer = scene.add.container();
    this.inputField = new AssetsTextInput(scene, 0, 0, {
      textureKey: "SpecialPaper_sum",
      width: inputWidth,
      height: 64,
      fontSize: 20,
      placeholder: "Message...",
      // Allow one extra code point so an oversized emoji paste fails validation.
      maxLength: (MESSAGE_LIMIT + 1) * 2,
    });
    this.sendButton = new AssetButton(scene, 0, 0, {
      label: "SEND",
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      width: SEND_WIDTH,
      height: 64,
      textStyles: { fontSize: 25 },
    });
    this.muteButton = new AssetButton(scene, 0, 0, {
      label: "MUTE",
      width: 120,
      height: 48,
      textureKey: "Button_Blue_3Slides",
      mode: "three-slice",
      textStyles: { fontSize: 18 },
    });
    this.add([
      this.header,
      this.muteButton,
      this.contentPanel,
      this.messageContainer,
      this.inputField,
      this.sendButton,
    ]);

    this.inputField.on("submit", this.submit, this);
    this.inputField.on("cancel", () => this.emit("cancel"));
    this.sendButton.on("click", this.submit, this);
    this.muteButton.on("click", () => this.emit("toggleMute"));
    this.inputField.on("focus", () => this.emit("focus"));
    this.inputField.on("blur", () => this.emit("blur"));
    this.inputField.on("change", () => {
      this.inputField.setProps({ validationMessage: this.props.feedback });
    });
    this.onRender(props);
  }

  protected onRender(changed: Partial<ChatPanelProps>): void {
    const resized = "width" in changed || "height" in changed;
    if (resized) this.layout();
    if (resized || "messages" in changed) this.renderMessages();
    this.muteButton.setProps({
      label: this.props.peerMuted ? "UNMUTE" : "MUTE",
      disabled: this.props.disabled || !this.props.canMute,
    });
    if ("disabled" in changed) {
      this.inputField.setProps({ disabled: this.props.disabled });
      this.sendButton.setProps({ disabled: this.props.disabled });
    }
    if ("feedback" in changed)
      this.inputField.setProps({ validationMessage: this.props.feedback });
  }

  private dimensions() {
    const width = Math.max(400, this.props.width);
    const height = Math.max(280, this.props.height);
    const contentWidth = width - PADDING_X * 2;
    const inputWidth = contentWidth - SEND_WIDTH - CONTROL_GAP;
    return { width, height, contentWidth, inputWidth };
  }

  private layout(): void {
    const { width, height, contentWidth, inputWidth } = this.dimensions();
    this.setSize(width, height);
    this.background?.destroy();
    // The wood texture includes transparent gutters on all four sides.
    this.background = new AssetPanel(this.scene, 0, 0, {
      width: width + 88,
      height: height + 80,
      textureKey: "woodTable",
      frameMode: "tile-nine",
    });
    this.addAt(this.background, 0);
    const inputY = height / 2 - 92;
    const top = -height / 2 + 76;
    const muteLeft = width / 2 - 24 - this.muteButton.width;
    this.muteButton.setPosition(
      muteLeft + this.muteButton.width / 2,
      -height / 2 + 30,
    );
    const ribbonWidth = Math.min(
      RIBBON_WIDTH,
      width - 48 - this.muteButton.width - CONTROL_GAP,
    );
    this.header
      .setScale(ribbonWidth / RIBBON_WIDTH)
      .setPosition(
        Math.min(0, muteLeft - CONTROL_GAP - ribbonWidth / 2),
        -height / 2 + 20,
      );
    this.contentPanel.setProps({
      width: contentWidth + 24,
      height: height - 88,
    });
    this.messageContainer
      .setPosition(-contentWidth / 2 + 8, top)
      .setSize(contentWidth - 16, inputY - 48 - top);
    this.inputField.setPosition((inputWidth - contentWidth) / 2, inputY);
    this.inputField.setProps({ width: inputWidth });
    this.sendButton.setPosition((contentWidth - SEND_WIDTH) / 2, inputY + 4);
  }

  private renderMessages(): void {
    const rows = this.messageContainer;
    rows.removeAll(true);
    const { messages } = this.props;
    const style = {
      fontFamily: UITheme.fonts.body,
      fontSize: 18,
      color: "#fff2cb",
    };
    if (!messages.length) {
      rows.add(this.scene.add.text(0, 0, "No messages yet", style));
      return;
    }
    const column = Math.min(120, Math.floor(rows.width / 3));
    let bottom = rows.height;
    for (let i = messages.length - 1; i >= 0 && bottom > 0; i--) {
      const { sender, text, isLocal } = messages[i];
      const name = this.scene.add.text(0, 0, "", {
        ...style,
        fontStyle: "bold",
        color: isLocal ? "#ffe28a" : "#8ed8ff",
      });
      const body = this.scene.add.text(column, 0, "", style);
      fitText(name, sender, column - 12, 1);
      fitText(
        body,
        text,
        rows.width - column,
        Math.floor(rows.height / body.getTextMetrics().fontSize),
      );
      const y = bottom - Math.max(name.height, body.height);
      if (y < 0) {
        name.destroy();
        body.destroy();
        break;
      }
      rows.add([name.setY(y), body.setY(y)]);
      bottom = y - 8;
    }
  }

  private submit(): void {
    if (this.props.disabled) return;
    const text = this.inputField.value.trim();
    if (!text || [...text].length > MESSAGE_LIMIT) {
      this.inputField.setProps({ validationMessage: "1–200 characters" });
      return;
    }
    this.emit("send", text);
  }

  public clearDraft(): void {
    this.inputField.clear();
    this.inputField.setProps({ validationMessage: this.props.feedback });
  }

  public focus(): void {
    this.inputField.focus();
  }

  public blur(): void {
    this.inputField.blur();
  }
}
