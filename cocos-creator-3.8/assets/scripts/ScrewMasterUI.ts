import {
  Color,
  EventTouch,
  Graphics,
  Label,
  Layers,
  Node,
  UITransform,
  view,
} from 'cc';
import { ACHIEVEMENTS, getAchievementProgress } from './achievements';
import { CAMPAIGN_SUMMARIES } from './levels';
import { hexToColor, SCREW_COLORS } from './palette';
import type { ScrewMasterController } from './ScrewMasterController';
import type {
  AchievementCategory,
  AchievementDefinition,
  BoosterId,
  HudSnapshot,
} from './types';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Pure programmatic Cocos Creator 3.8 2D Canvas UI.
 * Renders Title Screen, Color Toolboxes, Spare Holes, Boosters Dock,
 * Level Select, Achievements Modal, Achievement Popup Banner, and Result Modals
 * with zero external sprite/prefab dependencies.
 */
export class ScrewMasterUI {
  private canvasNode: Node;
  private controller: ScrewMasterController;

  private titleLayer: Node;
  private hudLayer: Node;
  private modalLayer: Node;
  private achievementToastLayer: Node;

  private lastHud: HudSnapshot | null = null;
  private showLevelSelect = false;
  private showAchievements = false;
  private achFilter: 'all' | AchievementCategory = 'all';
  private achievementQueue: AchievementDefinition[] = [];
  private activeAchTimer = 0;

  constructor(canvasNode: Node, controller: ScrewMasterController) {
    this.canvasNode = canvasNode;
    this.controller = controller;

    this.titleLayer = this.createFullscreenNode('TitleLayer');
    this.hudLayer = this.createFullscreenNode('HudLayer');
    this.modalLayer = this.createFullscreenNode('ModalLayer');
    this.achievementToastLayer = this.createFullscreenNode('AchievementToastLayer');

    this.canvasNode.addChild(this.titleLayer);
    this.canvasNode.addChild(this.hudLayer);
    this.canvasNode.addChild(this.modalLayer);
    this.canvasNode.addChild(this.achievementToastLayer);
  }

  private getViewSize(): { w: number; h: number } {
    const sz = view.getVisibleSize();
    return { w: Math.max(720, sz.width || 1280), h: Math.max(480, sz.height || 720) };
  }

  private createFullscreenNode(name: string): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    const ut = n.addComponent(UITransform);
    const { w, h } = this.getViewSize();
    ut.setContentSize(w, h);
    return n;
  }

  private createPanel(
    parent: Node,
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    bgColor: Color,
    borderColor?: Color,
    radius = 12,
  ): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(w, h);
    n.setPosition(x, y, 0);

    const g = n.addComponent(Graphics);
    g.fillColor = bgColor;
    g.roundRect(-w * 0.5, -h * 0.5, w, h, radius);
    g.fill();
    if (borderColor) {
      g.strokeColor = borderColor;
      g.lineWidth = 2;
      g.roundRect(-w * 0.5, -h * 0.5, w, h, radius);
      g.stroke();
    }
    parent.addChild(n);
    return n;
  }

  private createLabel(
    parent: Node,
    text: string,
    x: number,
    y: number,
    fontSize: number,
    color: Color,
    bold = false,
    maxWidth = 0,
  ): Label {
    const n = new Node('Label');
    n.layer = Layers.Enum.UI_2D;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(maxWidth > 0 ? maxWidth : 400, fontSize + 12);
    n.setPosition(x, y, 0);

    const lbl = n.addComponent(Label);
    lbl.string = text;
    lbl.fontSize = fontSize;
    lbl.lineHeight = fontSize + 8;
    lbl.color = color;
    lbl.isBold = bold;
    if (maxWidth > 0) {
      lbl.overflow = Label.Overflow.SHRINK;
    }
    parent.addChild(n);
    return lbl;
  }

  private createButton(
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    bg: Color,
    textColor: Color,
    onClick: () => void,
    border?: Color,
    fontSize = 18,
    disabled = false,
  ): Node {
    const panel = this.createPanel(
      parent,
      `Btn-${text}`,
      x,
      y,
      w,
      h,
      disabled ? new Color(bg.r, bg.g, bg.b, 120) : bg,
      border,
      12,
    );
    this.createLabel(
      panel,
      text,
      0,
      0,
      fontSize,
      disabled ? new Color(148, 163, 184, 255) : textColor,
      true,
      w - 16,
    );

    if (!disabled) {
      panel.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        this.controller.markUiConsumedTouch();
        e.propagationStopped = true;
      });
      panel.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        this.controller.markUiConsumedTouch();
        e.propagationStopped = true;
        onClick();
      });
    }
    return panel;
  }

  public enqueueAchievements(items: AchievementDefinition[]) {
    this.achievementQueue.push(...items);
    if (this.activeAchTimer <= 0 && this.achievementQueue.length > 0) {
      this.activeAchTimer = 3.8;
      this.renderAchievementToast();
    }
  }

  public tick(dt: number) {
    if (this.achievementQueue.length > 0) {
      this.activeAchTimer -= dt;
      if (this.activeAchTimer <= 0) {
        this.achievementQueue.shift();
        this.activeAchTimer = this.achievementQueue.length > 0 ? 3.8 : 0;
        this.renderAchievementToast();
      }
    }
  }

  public render(hud: HudSnapshot) {
    this.lastHud = hud;
    this.renderTitle(hud);
    this.renderHud(hud);
    this.renderModals(hud);
  }

  private renderTitle(hud: HudSnapshot) {
    this.titleLayer.destroyAllChildren();
    if (hud.phase !== 'title') return;

    const { w, h } = this.getViewSize();
    const topY = h * 0.5 - 70;
    const botY = -h * 0.5 + 88;

    // Title lockup at top-left leaving center 3D rotating cube open
    this.createLabel(
      this.titleLayer,
      '3D 螺丝大师',
      -w * 0.5 + 180,
      topY + 14,
      42,
      new Color(15, 23, 42, 255),
      true,
    );
    this.createLabel(
      this.titleLayer,
      'SCREW MASTER · Cocos Creator 3.8',
      -w * 0.5 + 215,
      topY - 24,
      16,
      new Color(71, 85, 105, 255),
      false,
    );

    // Mute toggle top-right
    this.createButton(
      this.titleLayer,
      this.controller.isMuted() ? '静音' : '音效',
      w * 0.5 - 70,
      topY,
      86,
      44,
      new Color(255, 255, 255, 240),
      new Color(30, 41, 59, 255),
      () => {
        this.controller.toggleMute();
        if (this.lastHud) this.render(this.lastHud);
      },
      new Color(203, 213, 225, 255),
      16,
    );

    // Primary CTA row at bottom
    const unlockedAch = Object.keys(hud.unlockedAchievements).length;
    const isReturning = hud.highLevelUnlocked > 1;
    this.createButton(
      this.titleLayer,
      isReturning ? `继续第 ${hud.levelId} 关` : '开始拆解',
      -155,
      botY,
      190,
      54,
      new Color(15, 23, 42, 255),
      new Color(255, 255, 255, 255),
      () => this.controller.startGame(),
      undefined,
      20,
    );

    this.createButton(
      this.titleLayer,
      '选择关卡',
      35,
      botY,
      140,
      54,
      new Color(255, 255, 255, 245),
      new Color(30, 41, 59, 255),
      () => {
        this.showLevelSelect = true;
        if (this.lastHud) this.renderModals(this.lastHud);
      },
      new Color(203, 213, 225, 255),
      18,
    );

    this.createButton(
      this.titleLayer,
      `成就 ${unlockedAch}/${ACHIEVEMENTS.length}`,
      195,
      botY,
      146,
      54,
      new Color(255, 255, 255, 245),
      new Color(180, 83, 9, 255),
      () => {
        this.showAchievements = true;
        if (this.lastHud) this.renderModals(this.lastHud);
      },
      new Color(203, 213, 225, 255),
      17,
    );

    this.createLabel(
      this.titleLayer,
      '点击螺丝拧出收纳 · 拖动 360° 旋转模型 · 滚轮缩放',
      0,
      botY - 46,
      14,
      new Color(71, 85, 105, 255),
    );
  }

  private renderHud(hud: HudSnapshot) {
    this.hudLayer.destroyAllChildren();
    if (hud.phase === 'title') return;

    const { w, h } = this.getViewSize();
    const topY = h * 0.5 - 46;
    const botY = -h * 0.5 + 52;

    // Top-left level status card
    const specPanel = this.createPanel(
      this.hudLayer,
      'SpecCard',
      -w * 0.5 + 145,
      topY,
      250,
      62,
      new Color(248, 250, 252, 242),
      new Color(203, 213, 225, 255),
    );
    this.createLabel(
      specPanel,
      `第 ${hud.levelId} 关 · ${hud.levelName}`,
      0,
      12,
      16,
      new Color(15, 23, 42, 255),
      true,
      230,
    );
    this.createLabel(
      specPanel,
      `螺丝 ${hud.collectedScrews}/${hud.totalScrews} · 得分 ${hud.score} · ${formatTime(hud.elapsedSeconds)}`,
      0,
      -13,
      13,
      new Color(71, 85, 105, 255),
      false,
      230,
    );

    // Top-right utility buttons
    const rightBtns: Array<{ label: string; onClick: () => void; active?: boolean; disabled?: boolean }> = [
      { label: '撤销', onClick: () => this.controller.undoLastMove(), disabled: !hud.canUndo },
      { label: '透视', onClick: () => this.controller.toggleXray(), active: hud.xrayActive },
      { label: '复位', onClick: () => this.controller.resetCameraView(false) },
      {
        label: '成就',
        onClick: () => {
          this.showAchievements = true;
          this.renderModals(hud);
        },
      },
      {
        label: this.controller.isMuted() ? '静音' : '音效',
        onClick: () => {
          this.controller.toggleMute();
          this.render(hud);
        },
      },
      { label: '暂停', onClick: () => this.controller.setPhase('paused') },
    ];

    const btnW = 58;
    const gap = 6;
    const startX = w * 0.5 - 24 - (btnW + gap) * rightBtns.length + btnW * 0.5;
    rightBtns.forEach((b, i) => {
      this.createButton(
        this.hudLayer,
        b.label,
        startX + i * (btnW + gap),
        topY,
        btnW,
        42,
        b.active ? new Color(37, 99, 235, 255) : new Color(248, 250, 252, 242),
        b.active ? new Color(255, 255, 255, 255) : new Color(30, 41, 59, 255),
        b.onClick,
        b.active ? new Color(29, 78, 216, 255) : new Color(203, 213, 225, 255),
        14,
        b.disabled,
      );
    });

    // Top-center Toolboxes Rack
    const boxW = 124;
    const boxGap = 12;
    const totalBoxRowW = hud.toolboxes.length * boxW + Math.max(0, hud.toolboxes.length - 1) * boxGap;
    const boxStartX = -totalBoxRowW * 0.5 + boxW * 0.5;
    const boxY = topY - 4;

    hud.toolboxes.forEach((box, idx) => {
      const theme = SCREW_COLORS[box.color];
      const bx = boxStartX + idx * (boxW + boxGap);
      const card = this.createPanel(
        this.hudLayer,
        `Toolbox-${box.uid}`,
        bx,
        boxY,
        boxW,
        70,
        hexToColor(theme.lightHex, 250),
        hexToColor(theme.darkHex, 255),
        12,
      );

      // Header strip
      this.createPanel(card, 'Header', 0, 22, boxW - 4, 22, hexToColor(theme.hex, 255), undefined, 8);
      this.createLabel(
        card,
        `${theme.emblemChar} ${theme.label}  ${box.filled}/3`,
        0,
        22,
        12,
        new Color(255, 255, 255, 255),
        true,
        boxW - 10,
      );

      // 3 screw sockets
      const g = card.addComponent(Graphics);
      for (let s = 0; s < 3; s++) {
        const sx = (s - 1) * 34;
        const sy = -13;
        g.fillColor = s < box.filled ? hexToColor(theme.hex, 255) : new Color(15, 23, 42, 42);
        g.circle(sx, sy, 12);
        g.fill();
        if (s < box.filled) {
          g.strokeColor = new Color(30, 41, 59, 220);
          g.lineWidth = 2.5;
          g.moveTo(sx - 5, sy);
          g.lineTo(sx + 5, sy);
          g.moveTo(sx, sy - 5);
          g.lineTo(sx, sy + 5);
          g.stroke();
        }
      }
    });

    // Spare Holding Holes Rail directly below toolboxes
    const holeCount = hud.spareSlots.length;
    const railW = Math.max(250, holeCount * 36 + 115);
    const emptyLeft = hud.spareSlots.filter((s) => s.color === null).length;
    const rail = this.createPanel(
      this.hudLayer,
      'SpareRail',
      0,
      boxY - 62,
      railW,
      40,
      new Color(237, 242, 247, 245),
      emptyLeft <= 1 ? new Color(245, 158, 11, 255) : new Color(203, 213, 225, 255),
      10,
    );

    this.createLabel(rail, '暂存孔', -railW * 0.5 + 38, 0, 13, new Color(71, 85, 105, 255), true, 64);

    const railG = rail.addComponent(Graphics);
    const holesStartX = -((holeCount - 1) * 34) * 0.5 + 16;
    hud.spareSlots.forEach((slot, i) => {
      const hx = holesStartX + i * 34;
      railG.fillColor = slot.color ? hexToColor(SCREW_COLORS[slot.color].hex, 255) : new Color(148, 163, 184, 140);
      railG.circle(hx, 0, 12);
      railG.fill();
      if (slot.color) {
        railG.strokeColor = new Color(30, 41, 59, 220);
        railG.lineWidth = 2.5;
        railG.moveTo(hx - 5, 0);
        railG.lineTo(hx + 5, 0);
        railG.moveTo(hx, -5);
        railG.lineTo(hx, 5);
        railG.stroke();
      }
    });

    if (hud.remainingQueueCount > 0) {
      this.createLabel(
        rail,
        `待出 ${hud.remainingQueueCount}`,
        railW * 0.5 - 38,
        0,
        12,
        new Color(100, 116, 139, 255),
        false,
        68,
      );
    }

    // Transient feedback toast
    if (hud.toast) {
      const toneBg =
        hud.toast.tone === 'warn'
          ? new Color(254, 243, 199, 250)
          : hud.toast.tone === 'good'
            ? new Color(209, 250, 229, 250)
            : new Color(255, 255, 255, 250);
      const toneText =
        hud.toast.tone === 'warn'
          ? new Color(146, 64, 14, 255)
          : hud.toast.tone === 'good'
            ? new Color(6, 95, 70, 255)
            : new Color(30, 41, 59, 255);
      const toastPanel = this.createPanel(
        this.hudLayer,
        'Toast',
        0,
        botY + 62,
        360,
        36,
        toneBg,
        new Color(203, 213, 225, 255),
        10,
      );
      this.createLabel(toastPanel, hud.toast.text, 0, 0, 14, toneText, true, 340);
    }

    // Bottom Booster Dock
    const boosters: Array<{ id: BoosterId; label: string; disabled: boolean }> = [
      { id: 'addHole', label: `加孔位 ×${hud.boosters.addHole}`, disabled: hud.spareSlots.length >= 7 || hud.boosters.addHole <= 0 },
      { id: 'clearHoles', label: `磁吸清孔 ×${hud.boosters.clearHoles}`, disabled: hud.boosters.clearHoles <= 0 || hud.spareSlots.every((s) => s.color === null) },
      { id: 'addBox', label: `加工具盒 ×${hud.boosters.addBox}`, disabled: hud.maxToolboxes >= 4 || hud.remainingQueueCount === 0 || hud.boosters.addBox <= 0 },
      { id: 'hint', label: `透视提示 ×${hud.boosters.hint}`, disabled: hud.boosters.hint <= 0 },
    ];

    const dockW = 540;
    this.createPanel(
      this.hudLayer,
      'BoosterDock',
      0,
      botY,
      dockW,
      62,
      new Color(248, 250, 252, 245),
      new Color(203, 213, 225, 255),
      16,
    );
    boosters.forEach((b, idx) => {
      const bx = (idx - 1.5) * 128;
      this.createButton(
        this.hudLayer,
        b.label,
        bx,
        botY,
        118,
        44,
        new Color(255, 255, 255, 255),
        new Color(15, 23, 42, 255),
        () => this.controller.useBooster(b.id),
        new Color(203, 213, 225, 255),
        14,
        b.disabled,
      );
    });
  }

  private renderAchievementToast() {
    this.achievementToastLayer.destroyAllChildren();
    const active = this.achievementQueue[0];
    if (!active) return;

    const { w, h } = this.getViewSize();
    const card = this.createPanel(
      this.achievementToastLayer,
      'AchToast',
      w * 0.5 - 176,
      h * 0.5 - 118,
      320,
      78,
      new Color(255, 255, 255, 252),
      new Color(217, 119, 6, 255),
      12,
    );
    const tierLabel = active.tier === 'gold' ? '金牌成就' : active.tier === 'silver' ? '银牌成就' : '铜牌成就';
    this.createLabel(card, `★ 成就解锁 · ${tierLabel}`, 0, 22, 13, new Color(217, 119, 6, 255), true, 290);
    this.createLabel(card, active.title, 0, 1, 17, new Color(15, 23, 42, 255), true, 290);
    this.createLabel(card, active.description, 0, -21, 13, new Color(71, 85, 105, 255), false, 290);

    card.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
      this.controller.markUiConsumedTouch();
      e.propagationStopped = true;
      this.achievementQueue.shift();
      this.activeAchTimer = this.achievementQueue.length > 0 ? 3.8 : 0;
      this.renderAchievementToast();
    });
  }

  private renderModals(hud: HudSnapshot) {
    this.modalLayer.destroyAllChildren();
    const { w, h } = this.getViewSize();

    const addScrim = () => {
      const scrim = this.createPanel(
        this.modalLayer,
        'Scrim',
        0,
        0,
        w,
        h,
        new Color(15, 23, 42, 135),
        undefined,
        0,
      );
      scrim.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        this.controller.markUiConsumedTouch();
        e.propagationStopped = true;
      });
      return scrim;
    };

    // 1. Achievements Modal
    if (this.showAchievements) {
      addScrim();
      const card = this.createPanel(
        this.modalLayer,
        'AchModal',
        0,
        0,
        660,
        520,
        new Color(255, 255, 255, 255),
        new Color(203, 213, 225, 255),
        18,
      );
      const unlockedCnt = Object.keys(hud.unlockedAchievements).length;
      this.createLabel(card, `工坊成就 (${unlockedCnt}/${ACHIEVEMENTS.length})`, -175, 228, 22, new Color(15, 23, 42, 255), true);
      this.createButton(
        card,
        '关闭',
        275,
        228,
        74,
        36,
        new Color(241, 245, 249, 255),
        new Color(51, 65, 85, 255),
        () => {
          this.showAchievements = false;
          this.renderModals(hud);
        },
        new Color(203, 213, 225, 255),
        14,
      );

      // Stats strip
      const speedText = hud.stats.fastestLevelSeconds !== null ? `${hud.stats.fastestLevelSeconds} 秒` : '—';
      this.createLabel(
        card,
        `累计拆螺丝: ${hud.stats.totalScrewsRemoved}   |   最快通关: ${speedText}   |   连胜: ${hud.stats.currentWinStreak} (最高 ${hud.stats.bestWinStreak})`,
        0,
        182,
        14,
        new Color(51, 65, 85, 255),
        true,
        620,
      );

      // Filter tabs
      const tabs: Array<{ id: 'all' | AchievementCategory; label: string }> = [
        { id: 'all', label: '全部' },
        { id: 'screws', label: '拆除总数' },
        { id: 'speed', label: '通关速度' },
        { id: 'streak', label: '连续通关' },
      ];
      tabs.forEach((t, idx) => {
        const active = this.achFilter === t.id;
        this.createButton(
          card,
          t.label,
          -180 + idx * 120,
          140,
          106,
          34,
          active ? new Color(15, 23, 42, 255) : new Color(241, 245, 249, 255),
          active ? new Color(255, 255, 255, 255) : new Color(71, 85, 105, 255),
          () => {
            this.achFilter = t.id;
            this.renderModals(hud);
          },
          undefined,
          13,
        );
      });

      const list =
        this.achFilter === 'all'
          ? ACHIEVEMENTS
          : ACHIEVEMENTS.filter((a) => a.category === this.achFilter);

      list.slice(0, 8).forEach((def, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = col === 0 ? -158 : 158;
        const cy = 72 - row * 82;
        const unlocked = Boolean(hud.unlockedAchievements[def.id]);
        const prog = getAchievementProgress(def, hud.stats, unlocked);

        const item = this.createPanel(
          card,
          `Ach-${def.id}`,
          cx,
          cy,
          296,
          70,
          unlocked ? new Color(255, 255, 255, 255) : new Color(248, 250, 252, 255),
          unlocked ? new Color(16, 185, 129, 255) : new Color(226, 232, 240, 255),
          10,
        );
        this.createLabel(
          item,
          `${unlocked ? '✓ ' : ''}${def.title}`,
          0,
          17,
          15,
          unlocked ? new Color(15, 23, 42, 255) : new Color(100, 116, 139, 255),
          true,
          270,
        );
        this.createLabel(item, def.description, 0, -2, 12, new Color(100, 116, 139, 255), false, 270);
        this.createLabel(
          item,
          `${unlocked ? '已解锁' : '未解锁'} · ${prog.label}`,
          0,
          -21,
          11,
          unlocked ? new Color(4, 120, 87, 255) : new Color(71, 85, 105, 255),
          true,
          270,
        );
      });
      return;
    }

    // 2. Level Select Modal
    if (this.showLevelSelect) {
      addScrim();
      const card = this.createPanel(
        this.modalLayer,
        'LevelModal',
        0,
        0,
        580,
        420,
        new Color(255, 255, 255, 255),
        new Color(203, 213, 225, 255),
        18,
      );
      this.createLabel(card, '选择关卡', -210, 174, 22, new Color(15, 23, 42, 255), true);
      this.createButton(
        card,
        '关闭',
        235,
        174,
        74,
        36,
        new Color(241, 245, 249, 255),
        new Color(51, 65, 85, 255),
        () => {
          this.showLevelSelect = false;
          this.renderModals(hud);
        },
        new Color(203, 213, 225, 255),
        14,
      );

      CAMPAIGN_SUMMARIES.forEach((lvl, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx = (col - 1) * 176;
        const cy = 62 - row * 138;
        const unlocked = lvl.id <= hud.highLevelUnlocked;
        const stars = hud.bestScores[lvl.id]?.stars ?? 0;
        const starText = '★'.repeat(stars) + '☆'.repeat(3 - stars);

        this.createButton(
          card,
          `第 ${lvl.id} 关 ${lvl.name}\n${unlocked ? starText : '未解锁'} · ${lvl.screws}颗`,
          cx,
          cy,
          162,
          116,
          unlocked ? new Color(248, 250, 252, 255) : new Color(241, 245, 249, 255),
          unlocked ? new Color(15, 23, 42, 255) : new Color(148, 163, 184, 255),
          () => {
            this.showLevelSelect = false;
            this.controller.loadLevel(lvl.id, 'playing');
          },
          lvl.id === hud.levelId ? new Color(37, 99, 235, 255) : new Color(203, 213, 225, 255),
          14,
          !unlocked,
        );
      });
      return;
    }

    // 3. Pause Modal
    if (hud.phase === 'paused') {
      addScrim();
      const card = this.createPanel(this.modalLayer, 'PauseCard', 0, 0, 360, 300, new Color(255, 255, 255, 255), new Color(203, 213, 225, 255), 18);
      this.createLabel(card, '游戏已暂停', 0, 102, 26, new Color(15, 23, 42, 255), true);
      this.createLabel(card, `第 ${hud.levelId} 关 · ${hud.levelName}`, 0, 68, 15, new Color(100, 116, 139, 255));
      this.createButton(card, '继续游戏', 0, 12, 260, 48, new Color(15, 23, 42, 255), new Color(255, 255, 255, 255), () => this.controller.setPhase('playing'));
      this.createButton(card, '重新开始本关', 0, -48, 260, 46, new Color(255, 255, 255, 255), new Color(30, 41, 59, 255), () => this.controller.restartLevel(), new Color(203, 213, 225, 255), 16);
      this.createButton(card, '返回主界面', 0, -104, 260, 42, new Color(241, 245, 249, 255), new Color(71, 85, 105, 255), () => this.controller.setPhase('title'), undefined, 15);
      return;
    }

    // 4. Victory Modal
    if (hud.phase === 'victory') {
      addScrim();
      const card = this.createPanel(this.modalLayer, 'WinCard', 0, 0, 420, 340, new Color(255, 255, 255, 255), new Color(203, 213, 225, 255), 18);
      const stars = '★'.repeat(hud.starsEarned) + '☆'.repeat(3 - hud.starsEarned);
      this.createLabel(card, stars, 0, 122, 34, new Color(245, 158, 11, 255), true);
      this.createLabel(card, '完美拆解！', 0, 76, 26, new Color(15, 23, 42, 255), true);
      this.createLabel(
        card,
        `得分 ${hud.score}  ·  用时 ${formatTime(hud.elapsedSeconds)}  ·  道具 ${hud.boostersUsedThisLevel} 次`,
        0,
        34,
        15,
        new Color(71, 85, 105, 255),
        false,
        380,
      );
      this.createButton(card, `进入第 ${hud.levelId + 1} 关`, 0, -32, 300, 52, new Color(37, 99, 235, 255), new Color(255, 255, 255, 255), () => this.controller.nextLevel(), undefined, 19);
      this.createButton(card, '重玩本关', -78, -104, 142, 44, new Color(255, 255, 255, 255), new Color(30, 41, 59, 255), () => this.controller.restartLevel(), new Color(203, 213, 225, 255), 15);
      this.createButton(card, '主界面', 78, -104, 142, 44, new Color(255, 255, 255, 255), new Color(30, 41, 59, 255), () => this.controller.setPhase('title'), new Color(203, 213, 225, 255), 15);
      return;
    }

    // 5. Defeat Modal
    if (hud.phase === 'defeat') {
      addScrim();
      const card = this.createPanel(this.modalLayer, 'DefeatCard', 0, 0, 420, 320, new Color(255, 255, 255, 255), new Color(203, 213, 225, 255), 18);
      this.createLabel(card, '暂存孔位已满', 0, 112, 26, new Color(15, 23, 42, 255), true);
      this.createLabel(card, '使用道具救援或重新规划拆解顺序', 0, 74, 15, new Color(71, 85, 105, 255));
      let y = 16;
      if (hud.boosters.clearHoles > 0) {
        this.createButton(card, `磁吸清孔继续 (剩余 ×${hud.boosters.clearHoles})`, 0, y, 310, 46, new Color(37, 99, 235, 255), new Color(255, 255, 255, 255), () => this.controller.useBooster('clearHoles'), undefined, 16);
        y -= 58;
      }
      if (hud.boosters.addHole > 0 && hud.spareSlots.length < 7) {
        this.createButton(card, `扩展 1 个暂存孔继续 (剩余 ×${hud.boosters.addHole})`, 0, y, 310, 46, new Color(219, 234, 254, 255), new Color(30, 64, 175, 255), () => this.controller.useBooster('addHole'), new Color(147, 197, 253, 255), 16);
        y -= 58;
      }
      this.createButton(card, '重新挑战本关', 0, y, 310, 46, new Color(15, 23, 42, 255), new Color(255, 255, 255, 255), () => this.controller.restartLevel(), undefined, 16);
    }
  }
}
