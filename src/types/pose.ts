/**
 * MediaPipe Pose Landmarker 33-point indices.
 * Reference: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
 */
export const LandmarkIndex = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export type LandmarkId = (typeof LandmarkIndex)[keyof typeof LandmarkIndex];

export const MEDIAPIPE_LANDMARK_COUNT = 33;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * 2D normalized image landmark (x, y in [0, 1], z relative depth).
 */
export interface NormalizedLandmark extends Vec3 {
  visibility: number;
}

/**
 * 3D metric world landmark in meters centered at hip midpoint.
 * MediaPipe convention: +x subject-left/image-right, +y downward (-y upward), -z toward camera.
 */
export interface WorldLandmark extends Vec3 {
  visibility: number;
}

export interface PoseFrame {
  /** Monotonic real-world timestamp in milliseconds. */
  timestampMs: number;
  /** 33 normalized 2D image landmarks. */
  landmarks: NormalizedLandmark[];
  /** 33 metric 3D world landmarks. */
  worldLandmarks: WorldLandmark[];
}

export type BodySide = 'left' | 'right';

export type CameraView =
  | 'front'
  | 'back'
  | 'side_left'
  | 'side_right'
  | 'oblique_front'
  | 'oblique_back'
  | 'unknown';
