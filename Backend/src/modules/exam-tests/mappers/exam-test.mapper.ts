import { ExamTestDocument, ExamPart, QuestionGroup } from 'src/database/schemas/exam-test.schema';
import { Types } from 'mongoose';

export function extractObjectId(ref: unknown): string {
  if (ref instanceof Types.ObjectId) {
    return ref.toHexString();
  }
  if (ref && typeof ref === 'object' && '_id' in ref) {
    const id = (ref as { _id: unknown })._id;
    return id instanceof Types.ObjectId ? id.toHexString() : String(id);
  }
  return String(ref);
}

export class ExamTestMapper {
  static toStudentSafeTest(test: ExamTestDocument) {
    const raw = typeof test.toObject === 'function' ? test.toObject() : test;
    
    let totalQuestions = 0;
    const partsSummary = (raw.parts || []).map((p: any) => {
      let partQCount = 0;
      let qMin = Infinity;
      let qMax = -Infinity;
      (p.questionGroups || []).forEach((g: any) => {
        (g.questions || []).forEach((q: any) => {
          partQCount++;
          const num = Number(q.number);
          if (num < qMin) qMin = num;
          if (num > qMax) qMax = num;
        });
      });
      totalQuestions += partQCount;
      if (qMin > qMax) {
        qMin = 1;
        qMax = Math.max(1, partQCount);
      }

      return {
        id: extractObjectId(p._id),
        type: p.type,
        partType: (p.type || 'PASSAGE').toUpperCase(),
        ordinal: p.ordinal,
        partNumber: p.ordinal,
        title: p.title,
        passageTitle: p.title,
        questionCount: partQCount,
        questionNumberRange: { start: qMin, end: qMax },
        durationSeconds: p.durationSeconds || null,
        available: true,
      };
    });

    const duration =
      raw.fullDurationSeconds !== undefined && raw.fullDurationSeconds !== null
        ? raw.fullDurationSeconds
        : raw.skill === 'READING'
          ? 3600
          : raw.skill === 'LISTENING'
            ? 1800
            : 900;

    return {
      id: extractObjectId(raw._id),
      skill: raw.skill,
      title: raw.title,
      subtitle: raw.subtitle,
      description: raw.description,
      version: raw.version,
      status: raw.status,
      purpose: raw.purpose || 'PRACTICE',
      forecastQuarter: raw.forecastQuarter,
      forecastImageUrls: Array.isArray(raw.forecastImageUrls) ? raw.forecastImageUrls : [],
      allowedModes: raw.allowedModes || ['PART', 'FULL'],
      passScore: raw.passScore ?? 70,
      fullDurationSeconds: duration,
      totalDurationSeconds: duration,
      partCount: partsSummary.length,
      totalQuestions,
      parts: partsSummary,
      tags: raw.tags || [],
      difficulty: raw.difficulty || 'TARGET_65',
      translationEnabled: raw.translationEnabled,
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date().toISOString(),
      publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : undefined,
      access: {
        canPractice: raw.status === 'PUBLISHED',
        reason: raw.status === 'PUBLISHED' ? null : 'Exam is not published yet',
      },
    };
  }

  static toStudentSafeFullTest(test: ExamTestDocument) {
    const raw = typeof test.toObject === 'function' ? test.toObject() : test;
    
    let totalQuestions = 0;
    const parts = (raw.parts || []).map((p: any) => {
      const safePart = ExamTestMapper.toStudentSafePart(p);
      totalQuestions += safePart.questionCount;
      return safePart;
    });

    const duration =
      raw.fullDurationSeconds !== undefined && raw.fullDurationSeconds !== null
        ? raw.fullDurationSeconds
        : raw.skill === 'READING'
          ? 3600
          : raw.skill === 'LISTENING'
            ? 1800
            : 900;

    return {
      id: extractObjectId(raw._id),
      skill: raw.skill,
      title: raw.title,
      subtitle: raw.subtitle,
      description: raw.description,
      version: raw.version,
      status: raw.status,
      purpose: raw.purpose || 'PRACTICE',
      forecastQuarter: raw.forecastQuarter,
      forecastImageUrls: Array.isArray(raw.forecastImageUrls) ? raw.forecastImageUrls : [],
      allowedModes: raw.allowedModes || ['PART', 'FULL'],
      passScore: raw.passScore ?? 70,
      fullDurationSeconds: duration,
      totalDurationSeconds: duration,
      partCount: parts.length,
      totalQuestions,
      parts,
      tags: raw.tags || [],
      difficulty: raw.difficulty || 'TARGET_65',
      translationEnabled: raw.translationEnabled,
      updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : new Date().toISOString(),
      publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : undefined,
      access: {
        canPractice: raw.status === 'PUBLISHED',
        reason: raw.status === 'PUBLISHED' ? null : 'Exam is not published yet',
      },
    };
  }

  static toStudentSafePart(part: any) {
    let qMin = Infinity;
    let qMax = -Infinity;
    let totalPartQuestions = 0;

    const questionGroups = (part.questionGroups || []).map((g: any, gIdx: number) => {
      const gQuestions = (g.questions || []).map((q: any) => {
        const qNum = Number(q.number);
        if (qNum < qMin) qMin = qNum;
        if (qNum > qMax) qMax = qNum;
        totalPartQuestions++;
        const isMulti =
          String(q.type || g.type).toUpperCase().includes('MULTIPLE_CHOICE_MULTIPLE') ||
          String(q.type || g.type).toUpperCase() === 'MCQ_MULTI';
        const computedMaxSelections =
          q.maxSelections ??
          g.maxSelections ??
          (isMulti ? Math.max(2, q.grading?.acceptedKeys?.length || 2) : 1);
        return {
          id: q.number.toString(),
          groupId: extractObjectId(g._id || `grp-${gIdx}`),
          questionNumber: q.number,
          number: q.number,
          prompt: q.prompt,
          questionType: q.type,
          type: q.type,
          points: q.points,
          options: q.options || [],
          maxSelections: computedMaxSelections,
          maxWords: q.grading?.maxWords || g.maxWords || undefined,
          ...(q.blankLabel ? { blankLabel: q.blankLabel } : {}),
          // Zero Leakage: NEVER leak grading, acceptedKeys, referenceParagraph, etc.
        };
      });

      return {
        id: extractObjectId(g._id || `grp-${gIdx}`),
        partId: extractObjectId(part._id),
        groupNumber: g.order || gIdx + 1,
        order: g.order || gIdx + 1,
        title: g.title,
        instructionHtml: g.instruction || '',
        instruction: g.instruction || '',
        questionType: g.type,
        type: g.type,
        questionNumberStart: gQuestions.length > 0 ? gQuestions[0].questionNumber : 1,
        questionNumberEnd: gQuestions.length > 0 ? gQuestions[gQuestions.length - 1].questionNumber : 1,
        sharedOptions: g.sharedOptions || [],
        summaryTemplateHtml: g.summaryTemplateHtml || undefined,
        diagramImageUrl: g.diagramImageUrl,
        maxSelections: g.maxSelections,
        maxWords: g.maxWords,
        questionIds: gQuestions.map((q: any) => q.questionNumber.toString()),
        questions: gQuestions,
      };
    });

    if (qMin > qMax) {
      qMin = 1;
      qMax = Math.max(1, totalPartQuestions);
    }

    return {
      id: extractObjectId(part._id),
      partNumber: part.ordinal,
      ordinal: part.ordinal,
      partType: (part.type || 'PASSAGE').toUpperCase(),
      type: part.type,
      title: part.title,
      passageTitle: part.title,
      passageHtml: part.contentHtml || '',
      contentHtml: part.contentHtml || null,
      audioAsset: (part.audioAssetId || part.audioPlaybackUrl)
        ? {
            assetId: part.audioAssetId ? extractObjectId(part.audioAssetId) : `audio-part-${part.ordinal}`,
            playbackUrl: part.audioPlaybackUrl || undefined,
            durationSeconds: part.durationSeconds || undefined,
            allowPause: part.audioAllowPause ?? true,
            allowSeek: part.audioAllowSeek ?? true,
            maxPlayCount: part.audioMaxPlayCount ?? null,
            mimeType: 'audio/wav',
          }
        : undefined,
      audio: (part.audioAssetId || part.audioPlaybackUrl)
        ? {
            assetId: part.audioAssetId ? extractObjectId(part.audioAssetId) : `audio-part-${part.ordinal}`,
            playbackUrl: part.audioPlaybackUrl,
          }
        : null,
      durationSeconds: part.durationSeconds || undefined,
      questionCount: totalPartQuestions,
      questionNumberRange: { start: qMin, end: qMax },
      questionGroups,
    };
  }

  static toTeacherDetailedTest(test: ExamTestDocument) {
    const raw = typeof test.toObject === 'function' ? test.toObject() : test;
    const draft = raw.draft && typeof raw.draft === 'object' ? raw.draft : null;
    const working: any = draft ? { ...raw, ...draft, _id: raw._id, version: raw.version, status: raw.status } : raw;
    const activeVersion = raw.version || 1;
    const hasDraft = Boolean(draft);
    const draftVersion = hasDraft ? (draft.draftVersion ?? activeVersion + 1) : null;

    let totalQuestions = 0;
    const parts = (working.parts || []).map((p: any) => {
      let partQCount = 0;
      let qMin = Infinity;
      let qMax = -Infinity;
      const questionGroups = (p.questionGroups || []).map((g: any, gIdx: number) => {
        partQCount += (g.questions || []).length;
        return {
          id: extractObjectId(g._id),
          partId: extractObjectId(p._id),
          type: g.type,
          questionType: g.type,
          title: g.title,
          instruction: g.instruction,
          instructionHtml: g.instruction || '',
          order: g.order || gIdx + 1,
          groupNumber: g.order || gIdx + 1,
          sharedOptions: g.sharedOptions,
          summaryTemplateHtml: g.summaryTemplateHtml || undefined,
          diagramImageUrl: g.diagramImageUrl,
          maxSelections: g.maxSelections,
          maxWords: g.maxWords,
          questions: (g.questions || []).map((q: any) => {
            const num = Number(q.number);
            if (num < qMin) qMin = num;
            if (num > qMax) qMax = num;
            const acceptedKeys = q.grading?.acceptedKeys || [];
            return {
              id: extractObjectId(q._id || `q-${q.number}`),
              number: q.number,
              questionNumber: q.number,
              prompt: q.prompt,
              type: q.type,
              questionType: q.type,
              points: q.points,
              options: q.options,
              maxSelections: q.maxSelections,
              maxWords: q.grading?.maxWords ?? g.maxWords ?? undefined,
              ...(q.blankLabel ? { blankLabel: q.blankLabel } : {}),
              ...(q.referenceParagraph ? { referenceParagraph: q.referenceParagraph } : {}),
              grading: q.grading,
              correctAnswer: acceptedKeys[0] || '',
              acceptedAnswers: acceptedKeys,
              explanation: q.explanation || undefined,
            };
          }),
        };
      });

      totalQuestions += partQCount;
      if (qMin > qMax) {
        qMin = 1;
        qMax = Math.max(1, partQCount);
      }

      return {
        id: extractObjectId(p._id),
        type: p.type,
        partType: (p.type || 'PASSAGE').toUpperCase(),
        ordinal: p.ordinal,
        partNumber: p.ordinal,
        title: p.title,
        passageTitle: p.title,
        contentHtml: p.contentHtml,
        passageHtml: p.contentHtml || '',
        sampleTranslationHtml: p.sampleTranslationHtml || '',
        minTranslationWords: p.minTranslationWords ?? 30,
        audioAssetId: p.audioAssetId ? extractObjectId(p.audioAssetId) : undefined,
        audioPlaybackUrl: p.audioPlaybackUrl,
        transcript: p.transcript,
        audioAllowPause: p.audioAllowPause ?? true,
        audioAllowSeek: p.audioAllowSeek ?? true,
        audioMaxPlayCount: p.audioMaxPlayCount ?? null,
        audioAsset: (p.audioAssetId || p.audioPlaybackUrl)
          ? {
              assetId: p.audioAssetId ? extractObjectId(p.audioAssetId) : `audio-part-${p.ordinal}`,
              playbackUrl: p.audioPlaybackUrl || undefined,
              durationSeconds: p.durationSeconds,
              allowPause: p.audioAllowPause ?? true,
              allowSeek: p.audioAllowSeek ?? true,
              maxPlayCount: p.audioMaxPlayCount ?? null,
              mimeType: 'audio/wav',
            }
          : undefined,
        durationSeconds: p.durationSeconds,
        questionCount: partQCount,
        questionNumberRange: { start: qMin, end: qMax },
        questionGroups,
      };
    });

    const duration =
      working.fullDurationSeconds !== undefined && working.fullDurationSeconds !== null
        ? working.fullDurationSeconds
        : working.skill === 'READING'
          ? 3600
          : working.skill === 'LISTENING'
            ? 1800
            : 900;

    return {
      id: extractObjectId(raw._id),
      title: working.title,
      subtitle: working.subtitle,
      skill: working.skill,
      description: working.description,
      examPreset: working.examPreset,
      allowedModes: working.allowedModes || ['PART', 'FULL'],
      passScore: working.passScore ?? 70,
      fullDurationSeconds: duration,
      totalDurationSeconds: duration,
      translationEnabled: working.translationEnabled,
      status: raw.status,
      purpose: working.purpose || 'PRACTICE',
      forecastQuarter: working.forecastQuarter,
      forecastImageUrls: Array.isArray(working.forecastImageUrls) ? working.forecastImageUrls : [],
      version: activeVersion,
      activeVersion,
      hasDraft,
      draftVersion,
      editRevision: raw.editRevision || 1,
      partCount: parts.length,
      totalQuestions,
      parts,
      difficulty: working.difficulty || 'TARGET_65',
      tags: working.tags || [],
      createdBy: extractObjectId(raw.createdBy),
      publishedAt: raw.publishedAt,
      createdAt: raw.createdAt,
      updatedAt: draft?.updatedAt ?? raw.updatedAt,
    };
  }
}

