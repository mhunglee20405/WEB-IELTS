import { ExamQuestionType } from 'src/database/schemas/enums';
import {
  normalizeText,
  normalizeTFNG,
  gradeExamQuestion,
  isMultiSelectQuestionType,
} from 'src/modules/submissions/submissions.service';

export interface GradingResult {
  isCorrect: boolean;
  awardedPoints: number;
}

export interface ObjectiveGradingResult extends GradingResult {
  points: number;
  correctAnswer: string;
  acceptedAnswers: string[];
}

function toAnswerString(studentAnswer: unknown): string {
  if (studentAnswer === null || studentAnswer === undefined) {
    return '';
  }
  return typeof studentAnswer === 'string' ? studentAnswer : String(studentAnswer);
}

export function gradeQuestion(
  type: ExamQuestionType | string,
  studentAnswer: any,
  gradingSpec: any,
  points = 1,
): GradingResult {
  if (!gradingSpec || !gradingSpec.acceptedKeys || gradingSpec.acceptedKeys.length === 0) {
    return { isCorrect: false, awardedPoints: 0 };
  }

  const acceptedKeys: string[] = gradingSpec.acceptedKeys;
  const caseSensitive = Boolean(gradingSpec.caseSensitive);
  let isCorrect = false;

  switch (type) {
    case ExamQuestionType.MULTIPLE_CHOICE_SINGLE:
    case ExamQuestionType.MATCHING_HEADINGS:
    case ExamQuestionType.MATCHING_INFORMATION:
    case ExamQuestionType.MATCHING_FEATURES:
    case ExamQuestionType.MATCHING_SENTENCE_ENDINGS: {
      const valStr = toAnswerString(studentAnswer);
      const normalizedStudent = normalizeText(valStr, false);
      isCorrect = acceptedKeys.some(
        (key) => normalizeText(key, false) === normalizedStudent,
      );
      break;
    }

    case ExamQuestionType.MULTIPLE_CHOICE_MULTIPLE: {
      // studentAnswer should be an array of string keys
      let studentArr: string[] = [];
      if (Array.isArray(studentAnswer)) {
        studentArr = studentAnswer
          .map((s) => normalizeText(toAnswerString(s), false))
          .filter(Boolean);
      } else if (typeof studentAnswer === 'string' && studentAnswer.trim()) {
        studentArr = [normalizeText(studentAnswer, false)];
      }

      const expectedSet = new Set(acceptedKeys.map((k) => normalizeText(k, false)));
      const studentSet = new Set(studentArr);

      if (expectedSet.size === studentSet.size) {
        let allMatch = true;
        for (const item of studentSet) {
          if (!expectedSet.has(item)) {
            allMatch = false;
            break;
          }
        }
        isCorrect = allMatch;
      }
      break;
    }

    case ExamQuestionType.TRUE_FALSE_NOT_GIVEN:
    case ExamQuestionType.YES_NO_NOT_GIVEN: {
      const valStr = toAnswerString(studentAnswer);
      const normalizedStudent = normalizeTFNG(valStr);
      isCorrect = acceptedKeys.some(
        (key) => normalizeTFNG(key) === normalizedStudent,
      );
      break;
    }

    case ExamQuestionType.SENTENCE_COMPLETION:
    case ExamQuestionType.SUMMARY_COMPLETION:
    case ExamQuestionType.NOTE_COMPLETION:
    case ExamQuestionType.TABLE_COMPLETION:
    case ExamQuestionType.FLOW_CHART_COMPLETION:
    case ExamQuestionType.DIAGRAM_LABEL_COMPLETION:
    case ExamQuestionType.SHORT_ANSWER: {
      const valStr = toAnswerString(studentAnswer);
      const normalizedStudent = normalizeText(valStr, caseSensitive);

      // Check max words if defined
      if (gradingSpec.maxWords && gradingSpec.maxWords > 0) {
        const words = normalizedStudent.split(' ').filter(Boolean);
        if (words.length > gradingSpec.maxWords) {
          return { isCorrect: false, awardedPoints: 0 };
        }
      }

      isCorrect = acceptedKeys.some(
        (key) => normalizeText(key, caseSensitive) === normalizedStudent,
      );
      break;
    }

    default: {
      const valStr = toAnswerString(studentAnswer);
      isCorrect = acceptedKeys.some(
        (key) => normalizeText(key, caseSensitive) === normalizeText(valStr, caseSensitive),
      );
      break;
    }
  }

  return {
    isCorrect,
    awardedPoints: isCorrect ? points : 0,
  };
}

export function gradeObjectiveAnswer(
  rawQuestion: any,
  studentAnswer: unknown,
): ObjectiveGradingResult {
  const raw =
    rawQuestion && typeof rawQuestion.toObject === 'function'
      ? rawQuestion.toObject()
      : rawQuestion || {};
  const points =
    raw.points !== undefined && raw.points !== null ? Number(raw.points) : 1;
  const qType = raw.type || raw.questionType || raw.groupType || 'mcq';

  if (
    raw.grading &&
    Array.isArray(raw.grading.acceptedKeys) &&
    raw.grading.acceptedKeys.length > 0
  ) {
    const acceptedAnswers = raw.grading.acceptedKeys.map((k: unknown) => String(k));
    const res = gradeExamQuestion(qType, studentAnswer, raw.grading, points);
    return {
      isCorrect: res.isCorrect,
      awardedPoints: res.isCorrect ? points : 0,
      points,
      correctAnswer: acceptedAnswers.join(' / '),
      acceptedAnswers,
    };
  }

  const spec = raw.answerSpecification || {};
  const caseSensitive = Boolean(spec.caseSensitive ?? raw.caseSensitive);
  const maxWords = spec.maxWords ?? raw.maxWords;

  let acceptedAnswers: string[] = [];
  if (Array.isArray(spec.acceptedAnswers) && spec.acceptedAnswers.length > 0) {
    acceptedAnswers = spec.acceptedAnswers.map((k: unknown) => String(k));
  } else if (Array.isArray(raw.acceptedKeys) && raw.acceptedKeys.length > 0) {
    acceptedAnswers = raw.acceptedKeys.map((k: unknown) => String(k));
  } else if (
    spec.correctKey !== undefined &&
    spec.correctKey !== null &&
    String(spec.correctKey) !== ''
  ) {
    if (isMultiSelectQuestionType(qType)) {
      acceptedAnswers = Array.isArray(spec.correctKey)
        ? spec.correctKey.map((k: unknown) => String(k))
        : String(spec.correctKey)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    } else {
      acceptedAnswers = [String(spec.correctKey)];
    }
  } else if (
    spec.exactMatch !== undefined &&
    spec.exactMatch !== null &&
    String(spec.exactMatch) !== ''
  ) {
    acceptedAnswers = [String(spec.exactMatch)];
  } else if (Array.isArray(raw.options)) {
    const correctOpts = raw.options.filter((o: any) => o && o.isCorrect);
    if (correctOpts.length > 0) {
      acceptedAnswers = correctOpts.map((o: any) =>
        String(o.key ?? o.id ?? o.text ?? ''),
      ).filter(Boolean);
    }
  }

  const correctAnswer =
    (spec.correctKey !== undefined && spec.correctKey !== null && String(spec.correctKey)) ||
    (spec.exactMatch !== undefined && spec.exactMatch !== null && String(spec.exactMatch)) ||
    acceptedAnswers[0] ||
    (Array.isArray(raw.options) ? raw.options.find((o: any) => o?.isCorrect)?.text || '' : '') ||
    '';

  if (acceptedAnswers.length === 0) {
    return {
      isCorrect: false,
      awardedPoints: 0,
      points,
      correctAnswer,
      acceptedAnswers: [],
    };
  }

  const res = gradeExamQuestion(
    qType,
    studentAnswer,
    {
      acceptedKeys: acceptedAnswers,
      caseSensitive,
      ...(maxWords ? { maxWords } : {}),
    },
    points,
  );

  return {
    isCorrect: res.isCorrect,
    awardedPoints: res.isCorrect ? points : 0,
    points,
    correctAnswer,
    acceptedAnswers,
  };
}

