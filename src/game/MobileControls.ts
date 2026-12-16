type Direction = 'up' | 'down' | 'left' | 'right';
type Action = 'pause' | 'restart' | 'menu' | 'shiftUp' | 'shiftDown' | 'slowMotion'
  | 'nitro' | 'fire' | 'acceptBoss' | 'refuseBoss';

const element = (id: string) => document.getElementById(id)!;
function hide(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}
const modes = ['Авто', 'Вкл', 'Выкл'];

export class MobileControls {
  private mode = 0;
  private screen = 'tools';
  private pointers = new Map<number, Direction>();
  private taps = new Set<Direction>();
  private actions = new Set<Action>();
  private portrait = matchMedia('(orientation: portrait)');
  private holds = document.querySelectorAll<HTMLButtonElement>('[data-hold]');
  private powers = document.querySelectorAll<HTMLButtonElement>('#powers button');
  pauseRequested = false;

  get enabled(): boolean {
    return this.mode === 1 || (this.mode === 0 && navigator.maxTouchPoints > 0);
  }

  constructor() {
    element('controls').hidden = false;
    // Phaser also listens on window. A tap on the overlay must not reach the canvas.
    for (const event of ['touchstart', 'touchend', 'touchcancel', 'mousedown', 'mouseup']) {
      element('controls').addEventListener(event, e => e.stopPropagation());
    }
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && document.fullscreenElement) event.stopImmediatePropagation();
    }, true);
    element('touch-mode').onclick = () => {
      this.mode = (this.mode + 1) % modes.length;
      this.applyMode();
    };
    this.applyMode();
    this.portrait.addEventListener('change', () => this.applyMode());
    for (const button of document.querySelectorAll<HTMLButtonElement>('.fullscreen')) {
      button.onclick = async () => {
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else await document.documentElement.requestFullscreen();
        } catch {
          alert('Полный экран недоступен. На iPhone откройте игру в Safari, выберите «Поделиться» → «На экран Домой» и запустите её с иконки.');
        }
      };
    }
    for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      button.onclick = () => this.actions.add(button.dataset.action as Action);
    }
    for (const button of this.holds) {
      const direction = button.dataset.hold as Direction;
      button.onpointerdown = event => {
        if (event.button !== 0) return;
        button.setPointerCapture(event.pointerId);
        this.pointers.set(event.pointerId, direction);
        this.taps.add(direction);
        button.classList.add('pressed');
      };
      button.onpointerup = button.onpointercancel = button.onlostpointercapture = event => {
        if (!this.pointers.delete(event.pointerId)) return;
        if (event.type !== 'pointerup') this.taps.delete(direction);
        if (![...this.pointers.values()].includes(direction)) button.classList.remove('pressed');
      };
    }
    window.addEventListener('blur', () => this.interrupt());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.interrupt(); });
  }

  private applyMode(): void {
    element('touch-mode').textContent = 'Сенсор · ' + modes[this.mode];
    document.body.classList.toggle('touch', this.enabled);
    element('rotate').hidden = !this.enabled || !this.portrait.matches;
    if (!element('rotate').hidden) this.interrupt();
  }

  private interrupt(): void {
    this.reset();
    if (this.screen === 'drive') this.pauseRequested = true;
  }

  private reset(): void {
    this.pointers.clear();
    this.taps.clear();
    this.actions.clear();
    this.pauseRequested = false;
    for (const button of this.holds) button.classList.remove('pressed');
  }

  show(screen: 'tools' | 'drive' | 'break' | 'none'): void {
    if (screen === this.screen) return;
    this.reset();
    if (this.screen !== 'none') element(this.screen).hidden = true;
    this.screen = screen;
    if (screen !== 'none') element(screen).hidden = false;
  }

  layout(driving: boolean, challenge: boolean, manual: boolean, slow: number, nitro: number, fire: number | null): void {
    hide(element('steering'), !driving);
    hide(element('pedals'), challenge);
    hide(element('gears'), !driving || !manual);
    hide(element('challenge'), !challenge);
    this.power(this.powers[0], slow, 'Время', 'с');
    this.power(this.powers[1], nitro, 'Нитро');
    const fireButton = this.powers[2];
    hide(fireButton, fire === null);
    if (fireButton.disabled !== (fire === 0)) fireButton.disabled = fire === 0;
  }

  private power(button: HTMLButtonElement, count: number, label: string, unit = ''): void {
    hide(button, count <= 0);
    if (button.hidden) return;
    const text = label + '\n' + Math.ceil(count) + unit;
    if (button.textContent !== text) button.textContent = text;
  }

  take(action: Action): boolean {
    return this.actions.delete(action);
  }

  held(direction: Direction): boolean {
    const tapped = this.taps.delete(direction);
    for (const value of this.pointers.values()) if (value === direction) return true;
    return tapped;
  }
}
