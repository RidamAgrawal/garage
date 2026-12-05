import Phaser from "phaser";

type UIArgs<T> = T extends (...args: infer A) => unknown ? A : never;

export abstract class UIComponent<TProps extends object, TEvents extends object>
  extends Phaser.GameObjects.Container
{
  protected props: TProps;
  private readonly localEvents = new Phaser.Events.EventEmitter();

  protected constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    props: TProps,
  ) {
    super(scene, x, y);
    this.props = props;
    scene.add.existing(this);
  }

  public getProps(): Readonly<TProps> {
    return this.props;
  }

  public setProps(partial: Partial<TProps>): void {
    const changed: Partial<TProps> = {};
    for (const key of Object.keys(partial) as (keyof TProps)[]) {
      if (!Object.is(this.props[key], partial[key]))
        changed[key] = partial[key];
    }
    if (Object.keys(changed).length === 0) return;
    this.props = { ...this.props, ...changed };
    this.onRender(changed);
  }

  public override on(
    event: string | symbol,
    listener: Function,
    context?: any,
  ): this;
  public on<K extends keyof TEvents>(
    event: K,
    listener: TEvents[K] & Function,
    context?: unknown,
  ): this;
  public override on(
    event: string | symbol,
    listener: Function,
    context?: any,
  ): this {
    if (this.isPhaserLifecycleEvent(event))
      return super.on(event as string, listener, context);
    this.localEvents.on(event as string, listener, context);
    return this;
  }

  public override once(
    event: string | symbol,
    listener: Function,
    context?: any,
  ): this;
  public once<K extends keyof TEvents>(
    event: K,
    listener: TEvents[K] & Function,
    context?: unknown,
  ): this;
  public override once(
    event: string | symbol,
    listener: Function,
    context?: any,
  ): this {
    if (this.isPhaserLifecycleEvent(event))
      return super.once(event as string, listener, context);
    this.localEvents.once(event as string, listener, context);
    return this;
  }

  public override off(
    event: string | symbol,
    listener?: Function,
    context?: any,
    once?: boolean,
  ): this;
  public off<K extends keyof TEvents>(
    event: K,
    listener?: TEvents[K] & Function,
    context?: unknown,
    once?: boolean,
  ): this;
  public override off(
    event: string | symbol,
    listener?: Function,
    context?: any,
    once?: boolean,
  ): this {
    if (this.isPhaserLifecycleEvent(event))
      return super.off(event as string, listener, context, once);
    this.localEvents.off(event as string, listener, context, once);
    return this;
  }

  public override emit(event: string | symbol, ...args: any[]): boolean;
  public emit<K extends keyof TEvents>(
    event: K,
    ...args: UIArgs<TEvents[K]>
  ): boolean;
  public override emit(event: string | symbol, ...args: any[]): boolean {
    if (this.isPhaserLifecycleEvent(event))
      return super.emit(event as string, ...args);
    return this.localEvents.emit(event as string, ...args);
  }

  private isPhaserLifecycleEvent(event: string | symbol): boolean {
    return [
      Phaser.GameObjects.Events.ADDED_TO_SCENE,
      Phaser.GameObjects.Events.REMOVED_FROM_SCENE,
      Phaser.GameObjects.Events.DESTROY,
    ].includes(event as string);
  }

  protected abstract onRender(changed: Partial<TProps>): void;

  public override destroy(fromScene?: boolean): void {
    this.localEvents.removeAllListeners();
    this.scene?.tweens.killTweensOf(this);
    for (const child of this.list) this.scene?.tweens.killTweensOf(child);
    super.destroy(fromScene);
  }
}
