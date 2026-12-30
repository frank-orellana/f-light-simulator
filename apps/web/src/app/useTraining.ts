// Training lesson runner, view lock, telemetry, and progression (extracted from App.vue).
import { computed, ref, watch, type Ref } from 'vue';
import type { AchievementSpec } from '@f-light/core/achievements';
import { syncAchievements } from '@f-light/core/gameAccount';
import { findLesson, nextLessonInTrack } from '@f-light/core/lessons';
import type { Vec3 } from '@f-light/core/math';
import type { Profile } from '@f-light/core/profile';
import { recordTutorialCompletion, recordTutorialScore, recordTutorialStep } from '@f-light/core/progress';
import type { FlightSession } from '@f-light/core/session';
import { TrainingRunner, type ResolvedSpawn, type TrainingSnapshot } from '@f-light/core/training';
import { findTutorial } from '@f-light/core/tutorials';
import type { Buzz } from '../input/haptics';
import { localGameAccount } from '../platform/gameAccount';
import { reportAsyncError } from '../platform/errors';
import { track } from '../platform/telemetry';
import type { Renderer, View } from '../render/scene';
import { tagCopy } from '../ui/trainingCopy';
import type { FlightChoice } from '../ui/StartMenu.vue';
import { t } from '../i18n';

export interface TrainingDeps {
  session: FlightSession;
  profile: Ref<Profile>;
  flying: Ref<boolean>;
  view: Ref<View>;
  flownViews: () => readonly View[];
  inVr: Ref<boolean>;
  getRenderer: () => Renderer | undefined;
  feel: (kind: Buzz) => void;
  save: () => void;
  showHint: (text: string, ms?: number) => void;
  fly: (choice: FlightChoice) => Promise<void>;
}

/** How long the note at the Menu button stays, ms: read, and its button found. */
const PAUSE_NOTE_MS = 6000;

export function useTraining(deps: TrainingDeps) {
  let trainingRunner: TrainingRunner | null = null;
  // The lesson's, the race's and the mission's snapshots are new every frame: in the template read
  // them only inside <Live>, else the whole page renders every frame; what seldom changes is below.
  const trainingSnapshot = ref<TrainingSnapshot | null>(null);
  const inLesson = computed(() => !!trainingSnapshot.value);
  /** In VR a lesson's step is showing where pause is ("Your controller"): the Menu button of the remote lights up. */
  const showingPause = computed(() => trainingSnapshot.value?.phase === 'running' && trainingSnapshot.value.banner === 'pause');
  /** The same on a flat screen, over the next step: a note at the Menu button, for a few seconds. */
  const pauseNote = ref(false);
  let pauseNoteEnds = 0;
  function showPauseNote(on: boolean) {
    clearTimeout(pauseNoteEnds);
    pauseNote.value = on;
    if (on) pauseNoteEnds = window.setTimeout(() => { pauseNote.value = false; }, PAUSE_NOTE_MS);
  }
  /** The lesson shows no flight readouts (the player watches the aircraft). */
  const lessonMinimal = computed(() => trainingSnapshot.value?.hud === 'minimal');
  const trainingUnlocked = ref<AchievementSpec[]>([]);
  /** The result is up: not yet in the lesson's last second, which is still flown (core END_SECONDS). */
  const trainingComplete = computed(() => !!trainingSnapshot.value?.resultShown);
  /** A lesson holding its view (the controller lesson) may fly the chase in VR: the comfort chase (render/cameras.ts). */
  const vrLessonChase = ref(false);

  let trainingUserChangedView = false;
  let lastLessonStepView: View | null = null;
  let applyingTrainingView = false;
  /** The lesson holds its steps' view (LessonDefinition.lockView: the controller lesson). */
  let trainingViewLocked = false;
  let lessonPilot: Vec3 | null = null;
  let unlockedAt = 0;

  /** This lesson's telemetry: the choice that started it; reported: its end was sent. */
  const lessonRun: { choice: FlightChoice | null; lesson: { id: string; track: string }; reported: boolean } = {
    choice: null, lesson: { id: '', track: '' }, reported: true,
  };

  // The pause menu opened: a lesson's step teaching it passes ("Your controller").
  watch(deps.flying, (now) => {
    if (now) return;
    trainingRunner?.notePause();
    showPauseNote(false);
  });

  watch(deps.inVr, (now) => {
    if (now) showPauseNote(false);
    if (!trainingRunner) return;
    trainingRunner.setHeadset(now);
    trainingSnapshot.value = trainingRunner.snapshot();
    showTraining(trainingSnapshot.value);
  });

  watch(deps.view, (next) => {
    if (!trainingRunner || applyingTrainingView) return;
    if (trainingViewLocked && lastLessonStepView && next !== lastLessonStepView) {
      setTrainingView(lastLessonStepView);
      deps.showHint(t.training.viewLocked);
      return;
    }
    trainingUserChangedView = true;
  }, { flush: 'sync' });

  function setTrainingView(next: View) {
    if (!deps.flownViews().includes(next)) next = deps.flownViews()[0] ?? next; // a full-size aircraft has no ground view
    applyingTrainingView = true;
    deps.view.value = next;
    applyingTrainingView = false;
    lastLessonStepView = next;
  }

  function placeLessonPilot() {
    if (trainingSnapshot.value) deps.getRenderer()?.setPilot(trainingSnapshot.value.pilot ?? lessonPilot ?? deps.session.map.pilot);
  }

  function applySpawn(spawn: ResolvedSpawn) {
    deps.session.resetTo(spawn.at, spawn.heading, spawn.options);
    lessonPilot = spawn.pilot ?? deps.session.map.pilot;
    deps.getRenderer()?.setPilot(lessonPilot);
  }

  function reportLessonStart(choice: FlightChoice, lesson: { id: string; track: string }) {
    Object.assign(lessonRun, { choice, lesson, reported: false });
    track({
      type: 'tutorial_start', tutorial: lesson.id, track: lesson.track, aircraft: choice.aircraft,
      map: deps.session.map.id, assist: deps.session.assist, xr: false,
    });
  }

  function reportLessonEnd(done?: { steps: number; attempts: number; elapsed: number }) {
    if (!trainingRunner || lessonRun.reported || !lessonRun.choice) return;
    lessonRun.reported = true;
    const snap = done ? undefined : trainingRunner.snapshot();
    const elapsed = done?.elapsed ?? snap!.elapsed;
    track({
      type: 'tutorial_finish', tutorial: lessonRun.lesson.id, aircraft: lessonRun.choice.aircraft, completed: !!done,
      stepReached: done?.steps ?? snap!.stepIndex + 1, attempts: done?.attempts ?? snap!.attempts,
      seconds: Math.round(elapsed * 10) / 10, xr: false,
    });
  }

  /** The step's markers, and its glowing part with the words on it. */
  function showTraining(s: TrainingSnapshot) {
    const labelled = s.tag?.part === 'propeller' ? 'throttle' : s.tag?.part;
    deps.getRenderer()?.setTraining(s.markers, s.partCallout ?? labelled ?? null, tagCopy(s));
  }

  function stopTraining() {
    reportLessonEnd();
    trainingRunner = null;
    showPauseNote(false);
    trainingSnapshot.value = null;
    trainingViewLocked = false;
    vrLessonChase.value = false;
    lessonPilot = null;
    trainingUnlocked.value = [];
    trainingUserChangedView = false;
    lastLessonStepView = null;
    const renderer = deps.getRenderer();
    renderer?.setTraining([], null);
    renderer?.setPilot(deps.session.startAt?.pilot ?? deps.session.map.pilot);
  }

  function startTraining(choice: FlightChoice): boolean {
    const lesson = choice.mode === 'training' ? findLesson(choice.tutorial) : undefined;
    if (!lesson) {
      stopTraining();
      return false;
    }
    reportLessonEnd(); // another lesson picked during this one
    deps.session.startAt = undefined; // lessons place the aircraft themselves
    trainingViewLocked = !!lesson.lockView;
    vrLessonChase.value = !!lesson.lockView;
    const runner = new TrainingRunner(
      lesson,
      deps.session.map,
      (x, z) => deps.session.sim.world.heightAt(x, z),
      nextLessonInTrack(lesson.id),
    );
    runner.skipIntro = deps.profile.value.skipControlsIntro;
    runner.setHeadset(deps.inVr.value);
    showPauseNote(false);
    trainingUnlocked.value = [];
    trainingUserChangedView = false;
    lastLessonStepView = null;
    runner.on((e) => {
      if (e.type === 'spawn_requested') {
        applySpawn(e.spawn);
        if (deps.inVr.value) deps.getRenderer()?.recentreVr(); // put elsewhere: in front of the eyes, not behind them
      } else if (e.type === 'step_started') {
        const stepView = lesson.steps[e.stepIndex]?.view ?? lesson.recommendedView;
        if (!trainingUserChangedView && stepView !== lastLessonStepView) {
          setTrainingView(stepView);
        }
      } else if (e.type === 'step_left_out') {
        showPauseNote(e.stepId === 'pause');
      } else if (e.type === 'gate_passed') {
        deps.feel('gate');
      } else if (e.type === 'step_completed') {
        deps.feel('step');
        deps.profile.value.progress = recordTutorialStep(deps.profile.value.progress, lesson.id, e.stepIndex + 1);
        deps.save();
      } else if (e.type === 'lesson_completed') {
        deps.feel(e.grade.passed ? 'finish' : 'missed');
        reportLessonEnd({ steps: lesson.steps.length, attempts: e.attempts, elapsed: e.elapsed });
        if (e.grade.passed) {
          const res = recordTutorialCompletion(deps.profile.value.progress, lesson.id, {
            aircraft: choice.aircraft,
            score: e.grade.score,
            elapsed: e.elapsed,
          });
          deps.profile.value.progress = res.progress;
          trainingUnlocked.value = res.unlocked;
          unlockedAt = performance.now();
          deps.save();
          syncAchievements(deps.profile.value.progress, localGameAccount).then(({ progress, pushed, pulled }) => {
            if (pushed.length || pulled.length) {
              deps.profile.value.progress = progress;
              deps.save();
            }
          }).catch(reportAsyncError);
        } else {
          deps.profile.value.progress = recordTutorialScore(deps.profile.value.progress, lesson.id, e.grade.score);
          deps.save();
        }
      }
    });
    trainingRunner = runner;
    runner.start();
    reportLessonStart(choice, lesson);
    trainingSnapshot.value = runner.snapshot();
    showTraining(trainingSnapshot.value);
    setTrainingView(trainingSnapshot.value.view);
    return true;
  }

  function replayLesson() {
    if (!trainingRunner) return;
    reportLessonEnd();
    trainingUnlocked.value = [];
    trainingRunner.goTo('start');
    if (lessonRun.choice) reportLessonStart(lessonRun.choice, lessonRun.lesson);
    trainingSnapshot.value = trainingRunner.snapshot();
    showTraining(trainingSnapshot.value);
  }

  function retryTrainingStep() {
    if (!trainingRunner) return;
    trainingRunner.goTo('retry');
    trainingSnapshot.value = trainingRunner.snapshot();
    showTraining(trainingSnapshot.value);
  }

  function skipTrainingStep() {
    if (!trainingRunner) return;
    trainingRunner.goTo('next');
    trainingSnapshot.value = trainingRunner.snapshot();
    showTraining(trainingSnapshot.value);
  }

  function startNextLesson(tutorialId: string) {
    const spec = findTutorial(tutorialId);
    deps.fly({
      ...deps.profile.value.flight,
      mode: 'training',
      tutorial: tutorialId,
      assist: spec?.assist ?? deps.profile.value.flight.assist,
    }).catch(reportAsyncError);
  }

  return {
    getRunner: () => trainingRunner,
    getUnlockedAt: () => unlockedAt,
    trainingSnapshot,
    inLesson,
    showingPause,
    pauseNote,
    lessonMinimal,
    trainingUnlocked,
    trainingComplete,
    vrLessonChase,
    placeLessonPilot,
    showTraining,
    stopTraining,
    startTraining,
    replayLesson,
    retryTrainingStep,
    skipTrainingStep,
    startNextLesson,
  };
}
