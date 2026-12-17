import defaultAiService from '../ai/aiService.js';

export const createGenerateMealPlanController = (aiService = defaultAiService) => {
  return async (req, res, next) => {
    try {
      const result = await aiService.generateMealPlan(req.body);

      res.status(200).json({
        status: 'ok',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
};

export const generateMealPlan = createGenerateMealPlanController();
