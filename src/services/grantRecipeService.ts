import { getCoreServices, type Identifier, type User } from "@digitalaidseattle/core";
import { FirestoreService } from "@digitalaidseattle/firebase";
import { collection, getDocs, limit, query, QueryConstraint, where } from "firebase/firestore";
import Handlebars from "handlebars";
import { FIRESTORE_COLLECTIONS } from "../constants/firestoreCollections";
import type { GrantContext, GrantRecipe } from "../types";
import { requireRecipeName } from "../utils/recipeValidation";
import { SettingsService } from "./settingsService";
import { Configuration } from "./Configuration";
import { UrlContextService } from "./urlContextService";

export const DUPLICATE_RECIPE_NAME_ERROR = "Duplicate recipe name already exists.";

class GrantRecipeService extends FirestoreService<GrantRecipe> {

  constructor() {
    super(FIRESTORE_COLLECTIONS.grantRecipes);
  }
  /**
   * Creates a blank recipe with default values.
   */
  empty(): GrantRecipe {
    const now = new Date();

    return {
      id: undefined,
      createdAt: now,
      createdBy: "",
      updatedAt: now,
      updatedBy: "",
      lastSubmitted: null,
      description: "",
      tags: [],
      rating: 0,
      template: "Create a grant proposal",
      prompt: "",
      contexts: [{ type: 'text', name: null, value: '', tokenCount: 0 }],
      outputsWithWordCount: [{ name: '', maxWords: 500, unit: 'words' }],
      inputParameters: [],
      tokenCount: 0,
      modelType: "gemini-2.5-flash",
    };
  }

  cleanGrantContext(context: GrantContext): GrantContext {
    const cleaned: GrantContext = {
      type: context.type,
      name: context.name,
      value: context.value,
      ...(context.tokenCount !== undefined && { tokenCount: context.tokenCount }),
      ...(context.fileUrl !== undefined && { fileUrl: context.fileUrl }),
    }
    delete cleaned.file;
    return cleaned;
  }

  cleanGrantRecipe(recipe: GrantRecipe): GrantRecipe {
    return {
      id: recipe.id,
      createdAt: recipe.createdAt,
      createdBy: recipe.createdBy,
      updatedAt: recipe.updatedAt,
      updatedBy: recipe.updatedBy,
      lastSubmitted: recipe.lastSubmitted,
      description: recipe.description,
      rating: recipe.rating,
      tags: recipe.tags,
      template: recipe.template,
      prompt: recipe.prompt,
      contexts: (recipe.contexts ?? []).map(gc => this.cleanGrantContext(gc)),
      inputParameters: recipe.inputParameters,
      outputsWithWordCount: recipe.outputsWithWordCount,
      tokenCount: recipe.tokenCount,
      modelType: recipe.modelType,
    };
  }

  /**
   * Create: generates and stores the compiled prompt,
   * then adds timestamps and user metadata.
   */
  async insert(
    entity: GrantRecipe,
    select?: string,
    mapper?: (json: any) => GrantRecipe,
    user?: User
  ): Promise<GrantRecipe> {
    requireRecipeName(entity, "save");

    const sessionUser = user ?? await getCoreServices().authService!.getUser();
    if (!sessionUser?.email) {
      throw new Error("grantRecipeService.insert: user.email is required");
    }

    const description = entity.description.trim();
    await this.assertUniqueDescription(description);

    // Compile prompt from template before saving
    const prompt = await this.generatePromptWithInputs(entity);
    const now = new Date();
    const userEmail = sessionUser.email;

    const saveRecipe = {
      ...entity,
      prompt,
      description,
      createdAt: now,
      createdBy: userEmail,
      updatedAt: now,
      updatedBy: userEmail,
    } as GrantRecipe;

    //insert needs to remove the id field, otherwise Firestore will throw an error
    const cleanedRecipe = this.cleanGrantRecipe(saveRecipe);
    delete cleanedRecipe.id;

    const inserted = await super.insert(
      cleanedRecipe,
      select,
      mapper,
      user
    );

    return {
      ...inserted,
      id: inserted.id,
    };
  }

  /**
   * Update: regenerates the prompt from the template
   * and refreshes metadata.
   */
  async update(
    entityId: Identifier,
    updatedFields: GrantRecipe,
    select?: string,
    mapper?: (json: any) => GrantRecipe,
    user?: User
  ): Promise<GrantRecipe> {
    requireRecipeName(updatedFields, "save");

    const sessionUser = user ?? await getCoreServices().authService!.getUser();
    if (!sessionUser) {
      throw new Error("No valid user found.");
    }

    const description = updatedFields.description.trim();
    await this.assertUniqueDescription(description, entityId);

    // Compile prompt from template before saving
    const prompt = await this.generatePromptWithInputs(updatedFields);
    const now = new Date();
    const userEmail = sessionUser.email;

    const saveRecipe = {
      ...updatedFields,
      prompt,
      description,
      updatedAt: now,
      updatedBy: userEmail,
    } as GrantRecipe;

    const cleanedRecipe = this.cleanGrantRecipe(saveRecipe);

    return super.update(
      entityId,
      cleanedRecipe,
      select,
      mapper,
      user
    );
  }

  async generatePromptWithInputs(recipe: GrantRecipe): Promise<string> {
    const settings = await SettingsService.getInstance().getSettings();
    const output_fragment = settings.outputTemplate;
    const lowerBoundPercentage = settings.lowerBoundPercentage;
    const compiled = Handlebars.compile(recipe.template + output_fragment);

    return compiled({
      outputs: recipe.outputsWithWordCount.map(output => ({
        ...output,
        upperBound: output.maxWords,
        lowerBound: Math.round(lowerBoundPercentage * output.maxWords)
      }))
    });
  }

  async updatePrompt(recipe: GrantRecipe): Promise<GrantRecipe> {
    const prompt = await this.generatePromptWithInputs(recipe);

    // If token counting is needed later, it can live here
    // For now we keep existing tokenCount
    return {
      ...recipe,
      prompt,
    };
  }

  async queryByConstraints(...constraints: QueryConstraint[]): Promise<GrantRecipe[]> {
    const querySnapshot = await getDocs(query(
      collection(this.db, this.collectionName),
      ...constraints
    ));

    return querySnapshot.docs.map(doc => ({
      ...doc.data(),
      id: doc.id,
    } as GrantRecipe));
  }

  async findByDescription(description: string): Promise<GrantRecipe[]> {
    return this.queryByConstraints(
      where("description", "==", description.trim()),
      limit(2)
    );
  }

  async descriptionExists(description: string, currentRecipeId?: Identifier | null): Promise<boolean> {
    if (description.trim().length === 0) {
      return false;
    }

    const recipes = await this.findByDescription(description);
    const currentId = currentRecipeId == null ? null : String(currentRecipeId);

    return recipes.some(recipe => String(recipe.id) !== currentId);
  }

  async assertUniqueDescription(description: string, currentRecipeId?: Identifier | null): Promise<void> {
    const hasDuplicateDescription = await this.descriptionExists(description, currentRecipeId);
    if (hasDuplicateDescription) {
      throw new Error(DUPLICATE_RECIPE_NAME_ERROR);
    }
  }

  // Count on blur rather than issuing an AI request for every keystroke.
  async countContextTokens(recipe: GrantRecipe, context: GrantContext): Promise<{ tokenCount: number | null, countError: unknown }> {
    const urlContextService = UrlContextService.getInstance();
    const grantAiService = Configuration.getInstance().aiService;

    const modelType = recipe.modelType;
    let tokenCount: number | null = null;
    let countError: unknown;
    try {
      if (context.type === 'url') {
        if (context.value && urlContextService.isValidUrl(context.value)) {
          const pageText = await urlContextService.fetchPageText(context.value);
          tokenCount = await grantAiService.calcTokenCount(modelType, pageText);
        }
      } else {
        tokenCount = await grantAiService.calcTokenCount(modelType, context.value || '');
      }
    } catch (err) {
      countError = err;
    }
    return { tokenCount, countError };
  }

}

export const grantRecipeService = new GrantRecipeService();
