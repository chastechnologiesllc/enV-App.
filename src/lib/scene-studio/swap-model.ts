/**
 * The two on-device detectors the drawn looks read the pictures with: MediaPipe Face Mesh (where each face's features are) and
 * Selfie Segmentation (which pixels are people), both Apache-2.0, as published on npm and loaded from the same public package
 * server the 2.5D step uses. Nothing is sent anywhere: the pictures are read on the person's own device. They only say who is
 * where; every pixel of the look is drawn by the person's own device from their own file.
 */
const FROM = "https://cdn.jsdelivr.net/npm/@mediapipe/";

export interface DetectorSpec {
  /** Where the detector's files are. */
  base: string;
  script: string;
  /** The hash of that script in that version, so a changed file on the server is refused. */
  integrity: string;
  /** The name the script puts on the page. */
  global: string;
}

export const FACE_DETECTOR: DetectorSpec = {
  base: `${FROM}face_mesh@0.4.1633559619/`,
  script: "face_mesh.js",
  integrity: "sha384-nKiz5QrpRlMQLw5nrZcprT7N9vmmAcIgV8TuGuep4x91V4JIPsXa+D44Wxj0guoa",
  global: "FaceMesh",
};

export const PERSON_DETECTOR: DetectorSpec = {
  base: `${FROM}selfie_segmentation@0.1.1675465747/`,
  script: "selfie_segmentation.js",
  integrity: "sha384-J/3LshwuX+2viPOY3En4QiZvdvlffDhZYH5MsMuLGdwcoGcYSA7EV1jXFsys0gIb",
  global: "SelfieSegmentation",
};
