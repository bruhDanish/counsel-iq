import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    timeout: 90000,
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const DEFAULT_MODEL_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash',
];

const MODEL_CHAIN = Array.from(
  new Set([
    ...(process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL.trim()] : []),
    ...DEFAULT_MODEL_CHAIN,
  ].filter(Boolean))
);

type GenerateParams = Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>;

function isTransientOrUnavailableError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  return (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    lower.includes('aborted') ||
    lower.includes('timeout') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('504') ||
    raw.includes('DEADLINE_EXCEEDED') ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('404') ||
    raw.includes('NOT_FOUND')
  );
}

/**
 * Calls Gemini generateContent across MODEL_CHAIN so temporary 503 capacity spikes
 * or model-specific limits automatically fail over to an available model.
 */
async function generateContentWithFallback(params: GenerateParams) {
  let lastError: unknown;
  for (let i = 0; i < MODEL_CHAIN.length; i++) {
    const model = MODEL_CHAIN[i];
    try {
      return await ai.models.generateContent({ ...params, model });
    } catch (err) {
      lastError = err;
      if (!isTransientOrUnavailableError(err) || i === MODEL_CHAIN.length - 1) {
        throw err;
      }
      console.warn(
        `[Gemini] ${model} failed transiently (${err instanceof Error ? err.message.slice(0, 100) : 'unknown'}), falling back to ${MODEL_CHAIN[i + 1]}`
      );
    }
  }
  throw lastError;
}

const app = express();
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'counseliq' });
});

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || !process.env.GEMINI_API_KEY) {
    return {
      status: 403,
      message: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached on the Gemini API. Please retry shortly or upgrade your key in Settings > Secrets.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'Gemini models are currently experiencing high demand. Please retry in a few moments.',
    };
  }
  if (
    raw.toLowerCase().includes('aborted') ||
    raw.includes('504') ||
    raw.includes('DEADLINE_EXCEEDED')
  ) {
    return {
      status: 504,
      message: 'Gemini request timed out before completing. Please try again.',
    };
  }
  return {
    status: 500,
    message: raw || 'Unexpected server error during Gemini analysis.',
  };
}

// 1. Real-time Co-Pilot Assist (Live RAG Cue Cards + Objection Alert + Checklist Tracking)
app.post('/api/live-assist', async (req: Request, res: Response) => {
  try {
    const { transcriptLines, knowledgeBase, checklistItems, studentContext } = req.body;

    if (!Array.isArray(transcriptLines) || transcriptLines.length === 0) {
      return res.status(400).json({ error: 'Transcript lines are required.' });
    }

    const transcriptText = transcriptLines
      .map((l: { speaker: string; text: string }) => `${l.speaker}: ${l.text}`)
      .join('\n');

    const kbText = Array.isArray(knowledgeBase)
      ? knowledgeBase
          .map(
            (k: { id: string; category: string; title: string; content: string; campus: string }) =>
              `[${k.id}] (${k.campus} / ${k.category}) ${k.title}: ${k.content}`
          )
          .join('\n')
      : '';

    const checklistText = Array.isArray(checklistItems)
      ? checklistItems.map((c: { id: string; label: string }) => `- ${c.id}: ${c.label}`).join('\n')
      : '';

    const response = await generateContentWithFallback({
      contents: `Analyze this ongoing admissions counseling call snippet in real time.

Student Context: ${JSON.stringify(studentContext ?? {})}

Official Institutional Knowledge Base (use ONLY these facts for cue cards):
${kbText}

Mandatory Counseling Checklist Items:
${checklistText}

Live Conversation Transcript (may contain English, Hindi, or Hinglish code-switching):
${transcriptText}

Return:
1. Relevant verified RAG cueCards (0 to 3 cards) answering any question or topic the student/parent just raised, grounded strictly in the Knowledge Base.
2. An objectionAlert if price sensitivity, placement skepticism, hostel/safety concern, or competitor comparison is detected (otherwise set detected to false).
3. coveredChecklistIds: list of checklist item IDs that the counselor has clearly addressed so far.
4. detectedLanguage: concise language label such as "English", "Hinglish (English + Hindi)", or "Hindi".`,
      config: {
        systemInstruction:
          'You are a real-time admissions counseling co-pilot. Be concise, grounded strictly in provided official policies, and accurate across English and Hinglish conversations.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cueCards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  verifiedAnswer: { type: Type.STRING },
                  sourceRef: { type: Type.STRING },
                },
                required: ['title', 'verifiedAnswer', 'sourceRef'],
              },
            },
            objectionAlert: {
              type: Type.OBJECT,
              properties: {
                detected: { type: Type.BOOLEAN },
                category: { type: Type.STRING },
                severity: { type: Type.STRING },
                signal: { type: Type.STRING },
                suggestedCounter: { type: Type.STRING },
              },
              required: ['detected', 'category', 'severity', 'signal', 'suggestedCounter'],
            },
            coveredChecklistIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            detectedLanguage: { type: Type.STRING },
          },
          required: ['cueCards', 'objectionAlert', 'coveredChecklistIds', 'detectedLanguage'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

// 2. Post-Call Structured Admissions Analysis + WhatsApp/Email Follow-up Drafts
app.post('/api/analyze-call', async (req: Request, res: Response) => {
  try {
    const {
      transcript,
      studentContext,
      previousStudentContext,
      counselorName,
      knowledgeBase,
      callerContext,
    } = req.body;

    if (!transcript || typeof transcript !== 'string' || transcript.trim().length < 10) {
      return res.status(400).json({ error: 'A valid call transcript is required.' });
    }

    const kbSummary = Array.isArray(knowledgeBase)
      ? knowledgeBase
          .map((k: { title: string; content: string; campus: string }) => `${k.campus} — ${k.title}: ${k.content}`)
          .join('\n')
      : '';

    const callerContextBlock = callerContext
      ? `\nVerified Caller Context:\n${JSON.stringify(callerContext)}`
      : '';

    const previousLeadBlock = previousStudentContext?.name
      ? `\nPreviously Linked Profile (user switched away from this profile — do NOT use this person's name): ${JSON.stringify({
          name: previousStudentContext.name,
          parentName: previousStudentContext.parentName,
          preferredCourse: previousStudentContext.preferredCourse,
          campus: previousStudentContext.campus,
        })}`
      : '';

    const targetLeadName = studentContext?.name || 'the linked student';
    const targetParentName = studentContext?.parentName || 'Parent/Guardian';

    const response = await generateContentWithFallback({
      contents: `Perform a thorough post-call admissions counseling analysis and output standardized clean English CRM records (even if the transcript contains Hinglish, Hindi, or regional expressions).

Linked Lead / Student Profile Context (AUTHORITATIVE target for this CRM record): ${JSON.stringify(studentContext ?? {})}
Counselor Name: ${counselorName || studentContext?.assignedCounselor || 'Admissions Counselor'}${previousLeadBlock}${callerContextBlock}

Reference Policies (for verifying accuracy in follow-up drafts):
${kbSummary}

Speaker Attribution & Name Comparison Rules:
1. Before extracting CRM fields, verify who is the Counselor (represents the institution, answers policy/fee/curriculum/hostel/placement questions, offers follow-ups) vs the Student (prospective applicant) vs the Parent (guardian asking about their ward, fees, safety, or logistics).
2. Compare the names spoken in the transcript against the Linked Lead / Student Profile (${targetLeadName}, Parent: ${targetParentName}).
3. Always address and refer to the currently linked lead/student (${targetLeadName}) and their parent (${targetParentName}) in summaryBullets, leadRationale, followupRecommendations, whatsappDraft, emailDraft (subject & body), and atRiskReason — NEVER retain a previously linked student's name. If the transcript mentions a different name, adapt the CRM summary and follow-up drafts for ${targetLeadName} and briefly note the transcript name discrepancy in summaryBullets.

Full Call Transcript:
${transcript}

Produce a complete structured analysis including:
- summaryBullets: 3 to 5 crisp executive summary points
- studentInterests: specific programs, campuses, facilities, or career goals expressed
- concernsAndObjections: each concern with topic, detail, and severity ("high", "medium", or "low")
- pendingQueries: specific unanswered questions the counselor must resolve before the next call
- commitmentsMade: explicit promises made by Counselor, Student, or Parent with deadline strings
- leadTemperature: "Hot", "Warm", or "Cold"
- leadRationale: one clear sentence justifying the lead temperature
- studentSentiment: "Positive", "Neutral", "Hesitant", or "Concerned"
- parentSentiment: "Positive", "Neutral", "Hesitant", "Concerned", or "Not Present"
- detectedLanguage: primary language or code-switching pattern used on the call
- talkToListenRatio: estimated integer percentage (0-100) of words spoken by the Counselor
- empathyScore: integer score (0-100) reflecting active listening and reassurance quality
- followupRecommendations: bestTimeToCall, top 3 openingTalkingPoints, and avoidMentioning (array of things not to pitch)
- whatsappDraft: short, warm, personalized WhatsApp message (under 110 words) addressing only what this student cared about and referencing promised documents
- emailDraft: subject and concise body for email follow-up
- atRiskFlag: true if there is high unresolved friction, strong budget/trust blocker, or refund/dropout signal
- atRiskReason: clear explanation if atRiskFlag is true, otherwise empty string`,
      config: {
        systemInstruction:
          'You are an expert admissions operations analyst. Extract accurate, non-hallucinated structured JSON CRM insights from English and Hinglish counseling calls.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summaryBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
            studentInterests: { type: Type.ARRAY, items: { type: Type.STRING } },
            concernsAndObjections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  topic: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  severity: { type: Type.STRING },
                },
                required: ['topic', 'detail', 'severity'],
              },
            },
            pendingQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
            commitmentsMade: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  owner: { type: Type.STRING },
                  promise: { type: Type.STRING },
                  deadline: { type: Type.STRING },
                },
                required: ['owner', 'promise', 'deadline'],
              },
            },
            leadTemperature: { type: Type.STRING },
            leadRationale: { type: Type.STRING },
            studentSentiment: { type: Type.STRING },
            parentSentiment: { type: Type.STRING },
            detectedLanguage: { type: Type.STRING },
            talkToListenRatio: { type: Type.INTEGER },
            empathyScore: { type: Type.INTEGER },
            followupRecommendations: {
              type: Type.OBJECT,
              properties: {
                bestTimeToCall: { type: Type.STRING },
                openingTalkingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                avoidMentioning: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['bestTimeToCall', 'openingTalkingPoints', 'avoidMentioning'],
            },
            whatsappDraft: { type: Type.STRING },
            emailDraft: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                body: { type: Type.STRING },
              },
              required: ['subject', 'body'],
            },
            atRiskFlag: { type: Type.BOOLEAN },
            atRiskReason: { type: Type.STRING },
          },
          required: [
            'summaryBullets',
            'studentInterests',
            'concernsAndObjections',
            'pendingQueries',
            'commitmentsMade',
            'leadTemperature',
            'leadRationale',
            'studentSentiment',
            'parentSentiment',
            'detectedLanguage',
            'talkToListenRatio',
            'empathyScore',
            'followupRecommendations',
            'whatsappDraft',
            'emailDraft',
            'atRiskFlag',
            'atRiskReason',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base || 'audio/webm';
}

// 3. Pre-Recorded & Live Segment Audio Transcription with Caller Context Identification
app.post('/api/transcribe', async (req: Request, res: Response) => {
  try {
    const {
      mimeType,
      base64Audio,
      studentContext,
      counselorName,
      knowledgeBase,
      speakerHint,
      defaultSpeaker,
      isLiveSegment,
    } = req.body;
    if (!base64Audio || !mimeType) {
      return res.status(400).json({ error: 'Audio data and MIME type are required.' });
    }

    const normalizedMime = normalizeAudioMimeType(String(mimeType));
    const fallbackSpeaker: 'Counselor' | 'Student' | 'Parent' =
      defaultSpeaker === 'Counselor' || defaultSpeaker === 'Student' || defaultSpeaker === 'Parent'
        ? defaultSpeaker
        : 'Student';

    const expectedCounselor = counselorName || studentContext?.assignedCounselor || 'Admissions Counselor';
    const studentInfo = studentContext
      ? `Student Name: ${studentContext.name || 'Unknown'}, Parent/Guardian Name: ${studentContext.parentName || 'Unknown'}, Target Course: ${studentContext.preferredCourse || 'Unknown'}, Target Campus: ${studentContext.campus || 'Unknown'}, Preferred Language: ${studentContext.preferredLanguage || 'Unknown'}`
      : 'No CRM student profile provided.';

    const kbTopics = Array.isArray(knowledgeBase) && knowledgeBase.length > 0
      ? knowledgeBase
          .slice(0, 12)
          .map((k: { campus: string; category: string; title: string }) => `- [${k.campus} / ${k.category}] ${k.title}`)
          .join('\n')
      : 'Admissions, fees, scholarships, hostel, placements, campus life.';

    const hintLine = typeof speakerHint === 'string' && speakerHint.trim()
      ? `\nUser-Provided Caller Hint: ${speakerHint.trim()}`
      : '';

    const segmentGuidance = isLiveSegment
      ? `\nThis is a short live microphone segment. Default speaker role if ambiguous from context alone: ${fallbackSpeaker}.`
      : '';

    const response = await generateContentWithFallback({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: base64Audio,
            },
          },
          {
            text: `Listen to the entire admissions counseling audio first to establish who each speaker is, then produce an accurate speaker-diarized verbatim transcript.

Known Call Participants & CRM Context:
- Expected Counselor: ${expectedCounselor}
- Student / Parent Profile: ${studentInfo}${hintLine}${segmentGuidance}
- Institutional Knowledge Topics (explained by the Counselor, inquired about by Student/Parent):
${kbTopics}

Role Identification Rules:
1. Counselor: Speaks on behalf of the institution/admissions team; greets from the admissions office, explains programs, fees, scholarships, loans, hostel, shuttle, or placement policies, asks qualification questions, and commits to sending brochures/emails.
2. Student: Prospective applicant asking about courses, eligibility, entrance scores, campus life, labs, or placements for themselves.
3. Parent: Father, mother, or guardian asking on behalf of their child/ward (e.g. "my son", "my daughter", "mera beta/beti", family budget, safety, hostel, or relocation).
4. Keep speaker attribution strictly consistent by voice and conversational role from start to finish — do NOT swap Counselor and Student/Parent mid-call.
5. Transcribe ALL audible speech verbatim on each turn (even for short 1-sentence clips, quiet speech, or noisy audio), preserving Hinglish, Hindi, or English words cleanly in Latin script where natural. Only return an empty turns array if there is genuinely zero speech.`,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are an expert bilingual (English/Hinglish/Hindi) admissions call diarization engine. Always identify caller roles from full conversational context and voice consistency before emitting transcript turns.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            callerContext: {
              type: Type.OBJECT,
              properties: {
                callDirection: { type: Type.STRING },
                contextSummary: { type: Type.STRING },
                speakers: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      speakerLabel: { type: Type.STRING, enum: ['Counselor', 'Student', 'Parent'] },
                      detectedName: { type: Type.STRING },
                      confidence: { type: Type.STRING, enum: ['High', 'Medium', 'Low'] },
                      evidence: { type: Type.STRING },
                    },
                    required: ['speakerLabel', 'detectedName', 'confidence', 'evidence'],
                  },
                },
              },
              required: ['callDirection', 'contextSummary', 'speakers'],
            },
            turns: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING, enum: ['Counselor', 'Student', 'Parent'] },
                  text: { type: Type.STRING },
                },
                required: ['speaker', 'text'],
              },
            },
          },
          required: ['callerContext', 'turns'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      callerContext?: {
        callDirection: string;
        contextSummary: string;
        speakers: Array<{
          speakerLabel: 'Counselor' | 'Student' | 'Parent';
          detectedName: string;
          confidence: 'High' | 'Medium' | 'Low';
          evidence: string;
        }>;
      };
      turns?: Array<{ speaker: string; text: string }>;
    };

    const validTurns = (parsed.turns ?? [])
      .map((t) => {
        const normalized =
          t.speaker === 'Counselor' || t.speaker === 'Student' || t.speaker === 'Parent'
            ? t.speaker
            : fallbackSpeaker;
        return { speaker: normalized, text: (t.text ?? '').trim() };
      })
      .filter((t) => t.text.length > 0);

    let transcript = validTurns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
    let callerContext = parsed.callerContext ?? null;

    // Fallback: if structured diarization returned empty turns, retry plain verbatim transcription
    if (!transcript) {
      const fallbackRes = await generateContentWithFallback({
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Audio,
              },
            },
            {
              text: `Transcribe any spoken words in this audio verbatim in Latin script (English/Hinglish/Hindi). Prefix each speaker turn with Counselor:, Student:, or Parent: (defaulting to ${fallbackSpeaker}: if only one speaker is heard). If there is truly no speech at all, reply with exactly NO_SPEECH.`,
            },
          ],
        },
      });
      const rawText = (fallbackRes.text ?? '').trim();
      if (rawText && !/^NO_SPEECH$/i.test(rawText) && !/^\[?(silence|no speech)\]?$/i.test(rawText)) {
        const lines = rawText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => (/^(Counselor|Student|Parent):/i.test(l) ? l : `${fallbackSpeaker}: ${l}`));
        transcript = lines.join('\n');
        callerContext = callerContext ?? {
          callDirection: isLiveSegment ? 'Live Segment' : 'Recorded Call',
          contextSummary: `Transcribed via verbatim fallback (default speaker: ${fallbackSpeaker}).`,
          speakers: [
            {
              speakerLabel: fallbackSpeaker,
              detectedName: fallbackSpeaker === 'Counselor' ? expectedCounselor : (studentContext?.name || fallbackSpeaker),
              confidence: 'Medium',
              evidence: 'Fallback verbatim transcription.',
            },
          ],
        };
      }
    }

    if (!transcript) {
      return res.status(422).json({ error: 'No speech could be transcribed from the provided audio file.' });
    }

    return res.json({
      transcript,
      callerContext,
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

// 4. Multi-Call Unified Pre-Call Brief & Next Action Plan
app.post('/api/followup-plan', async (req: Request, res: Response) => {
  try {
    const { student, calls } = req.body;
    if (!student || !Array.isArray(calls)) {
      return res.status(400).json({ error: 'Student and call history array are required.' });
    }

    const historyBlock = calls
      .map(
        (c: { date: string; summaryBullets: string[]; pendingQueries: string[]; commitments: Array<{ promise: string; status: string }> }, idx: number) =>
          `Call ${idx + 1} (${c.date}):\nSummary: ${(c.summaryBullets || []).join('; ')}\nPending Queries: ${(c.pendingQueries || []).join('; ')}\nCommitments: ${(c.commitments || []).map((cm) => `${cm.promise} [${cm.status}]`).join('; ')}`
      )
      .join('\n\n');

    const response = await generateContentWithFallback({
      contents: `Synthesize a crisp 30-Second Pre-Call Brief for an admissions counselor about to dial a follow-up call.

Student: ${student.name} (Parent: ${student.parentName}), Course: ${student.preferredCourse}, Campus: ${student.campus}, Status: ${student.leadStatus}, Preferred Language: ${student.preferredLanguage}

Chronological Call History:
${historyBlock || 'No prior calls recorded yet.'}

Return a tight, high-context action plan the counselor can read in 30 seconds before dialing.`,
      config: {
        systemInstruction:
          'You synthesize multi-call admissions histories into crisp, actionable pre-call briefs with zero fluff.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            thirtySecondBrief: { type: Type.STRING },
            priorityTalkingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            unresolvedBlockers: { type: Type.ARRAY, items: { type: Type.STRING } },
            doNotPitch: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendedWindow: { type: Type.STRING },
          },
          required: [
            'thirtySecondBrief',
            'priorityTalkingPoints',
            'unresolvedBlockers',
            'doNotPitch',
            'recommendedWindow',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return res.json(parsed);
  } catch (err) {
    const { status, message } = formatApiError(err);
    return res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const rootDir = path.basename(__dirname) === 'build' ? path.resolve(__dirname, '..') : __dirname;
    const distPath = path.join(rootDir, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CounselIQ server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CounselIQ server:', err);
  process.exit(1);
});
