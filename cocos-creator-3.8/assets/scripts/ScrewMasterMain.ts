import {
  _decorator,
  Camera,
  Canvas,
  Color,
  Component,
  DirectionalLight,
  Layers,
  Node,
  UITransform,
  view,
} from 'cc';
import { ScrewMasterController } from './ScrewMasterController';
import { ScrewMasterUI } from './ScrewMasterUI';

const { ccclass } = _decorator;

/**
 * Entry component attached to ScrewMasterRoot in assets/scenes/Main.scene.
 * Bootstraps 3D camera, studio lighting, 2D Canvas + UICamera, game controller, and UI.
 */
@ccclass('ScrewMasterMain')
export class ScrewMasterMain extends Component {
  private controller: ScrewMasterController | null = null;
  private ui: ScrewMasterUI | null = null;

  protected onLoad(): void {
    const scene = this.node.scene;
    if (!scene) return;

    // 1. Find or create 3D Main Camera
    let mainCamNode = scene.getChildByName('Main Camera');
    let mainCam: Camera | null = mainCamNode ? mainCamNode.getComponent(Camera) : null;
    if (!mainCamNode || !mainCam) {
      mainCamNode = new Node('Main Camera');
      scene.addChild(mainCamNode);
      mainCam = mainCamNode.addComponent(Camera);
    }
    mainCam.projection = Camera.ProjectionType.PERSPECTIVE;
    mainCam.fov = 42;
    mainCam.near = 0.1;
    mainCam.far = 100;
    mainCam.priority = 0;
    mainCam.clearFlags = Camera.ClearFlag.SOLID_COLOR;
    mainCam.clearColor = new Color(230, 237, 245, 255);
    mainCam.visibility = Layers.Enum.DEFAULT;

    // 2. Ensure studio fill light exists alongside Main Light
    if (!scene.getChildByName('Fill Light')) {
      const fillNode = new Node('Fill Light');
      fillNode.setRotationFromEuler(25, -135, 0);
      const fillLight = fillNode.addComponent(DirectionalLight);
      fillLight.color = new Color(214, 232, 255, 255);
      fillLight.illuminance = 24000;
      scene.addChild(fillNode);
    }

    // 3. Create 2D UI Canvas + dedicated ortho UICamera
    let canvasNode = scene.getChildByName('Canvas');
    if (!canvasNode) {
      canvasNode = new Node('Canvas');
      canvasNode.layer = Layers.Enum.UI_2D;
      const ut = canvasNode.addComponent(UITransform);
      const sz = view.getVisibleSize();
      ut.setContentSize(sz.width || 1280, sz.height || 720);
      const canvas = canvasNode.addComponent(Canvas);

      const uiCamNode = new Node('UICamera');
      uiCamNode.layer = Layers.Enum.UI_2D;
      const uiCam = uiCamNode.addComponent(Camera);
      uiCam.projection = Camera.ProjectionType.ORTHO;
      uiCam.priority = 10;
      uiCam.clearFlags = Camera.ClearFlag.DEPTH_ONLY;
      uiCam.visibility = Layers.Enum.UI_2D;
      uiCamNode.setPosition(0, 0, 1000);
      canvasNode.addChild(uiCamNode);

      canvas.cameraComponent = uiCam;
      canvas.alignCanvasWithScreen = true;
      scene.addChild(canvasNode);
    }

    // 4. Mount game controller & UI
    this.controller = new ScrewMasterController(
      this.node,
      mainCam,
      (snapshot) => {
        this.ui?.render(snapshot);
      },
      (unlockedItems) => {
        this.ui?.enqueueAchievements(unlockedItems);
      },
    );
    this.ui = new ScrewMasterUI(canvasNode, this.controller);
    this.ui.render(this.controller.getHudSnapshot());
  }

  protected update(dt: number): void {
    this.controller?.tick(dt);
    this.ui?.tick(dt);
  }

  protected onDestroy(): void {
    this.controller?.dispose();
    this.controller = null;
    this.ui = null;
  }
}
