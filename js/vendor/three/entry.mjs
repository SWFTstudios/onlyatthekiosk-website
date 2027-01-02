/**
 * three.js for the 3D kiosk (js/kiosk-3d.js), cut down to what it uses.
 * After adding an export here, rebuild three-kiosk.min.js from any folder
 * with three@0.188.0 and esbuild installed:
 *
 *   npx esbuild entry.mjs --bundle --minify --format=esm --target=es2020 \
 *     --legal-comments=none --banner:js="/* three.js r188, MIT, see LICENSE *\/" \
 *     --outfile=three-kiosk.min.js
 */
export {
  AdditiveBlending, Box3, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DirectionalLight, DoubleSide,
  FogExp2, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  Points, PointsMaterial, Raycaster, RepeatWrapping, Scene, SRGBColorSpace, TubeGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
