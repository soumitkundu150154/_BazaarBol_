const WORD_NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const parseCountToken = (token) => {
  if (!token) return null;
  const normalized = token.trim().toLowerCase();
  if (/^\d+$/.test(normalized)) {
    const num = Number(normalized);
    return num >= 1 && num <= 100 ? num : null;
  }
  return WORD_NUMBERS[normalized] ?? null;
};

export const extractContextFromPrompt = (prompt = '') => {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    return {
      peopleCount: undefined,
      mealType: undefined,
      budget: null,
    };
  }

  const text = prompt.trim();

  let peopleCount;
  const peoplePatterns = [
    /\b(?:for|serves?|serving|feeds?|family\s+of|party\s+of|group\s+of)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:people|persons|guests|members|servings|portions|adults|folks)?\b/i,
    /\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:people|persons|guests|members|servings|portions|folks)\b/i,
  ];

  for (const pattern of peoplePatterns) {
    const match = text.match(pattern);
    if (match) {
      const parsed = parseCountToken(match[1]);
      if (parsed) {
        peopleCount = parsed;
        break;
      }
    }
  }

  let mealType;
  if (/\bbreakfast\b/i.test(text)) {
    mealType = 'breakfast';
  } else if (/\blunch\b/i.test(text)) {
    mealType = 'lunch';
  } else if (/\bdinner\b/i.test(text)) {
    mealType = 'dinner';
  } else if (/\bsnacks?\b/i.test(text)) {
    mealType = 'snacks';
  }

  let budget = null;
  const budgetMatch = text.match(
    /\b(?:under|within|below|max|budget(?:\s+of)?)\s+([$€£₹৳]?\s*\d+(?:\.\d+)?(?:\s*(?:bdt|tk|taka|usd|eur|gbp|inr|rs|\$))?)\b/i
  );
  if (budgetMatch) {
    budget = budgetMatch[1].trim().slice(0, 60);
  }

  return {
    peopleCount,
    mealType,
    budget,
  };
};
