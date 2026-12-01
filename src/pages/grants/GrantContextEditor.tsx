/**
 *  GrantContextEditor.ts
 *
 *  @copyright 2025 Digital Aid Seattle
 *
 */
import { CheckCircleOutlined, DeleteOutlined, FileOutlined, FontSizeOutlined, InfoCircleOutlined, LinkOutlined, PlusOutlined } from '@ant-design/icons';
import { Box, Button, Card, CardContent, CardHeader, CircularProgress, FormControl, FormHelperText, IconButton, InputAdornment, Stack, TextField, Toolbar, Tooltip, Typography } from "@mui/material";
import React, { useContext, useEffect, useRef, useState } from 'react';

import { useHelp, useNotifications } from '@digitalaidseattle/core';
import { FileUploadDialog } from '../../components/FileUploadDialog';
import { GrantRecipeContext } from '../../components/GrantRecipeContext';
import { HelpTopicContext } from '../../components/HelpTopicContext';
import { RECIPE_STRINGS } from '../../constants/grantRecipe';
import { Configuration } from '../../services/Configuration';
import { GrantContext, GrantRecipe } from '../../types';
import { DUPLICATE_PROJECT_CONTEXT_ERROR } from '../../utils/recipeValidation';
import { UrlContextService } from '../../services/urlContextService';
import { getContextTokenLabel } from './contextTokenUtils';
import { contextFileType, processContextFile, SUPPORTED_FILE_TYPES, SUPPORTED_FILE_LABEL } from '../../services/projectContextFiles';

const urlContextService = UrlContextService.getInstance();

const LABEL_UPLOAD_TITLE = "Select files";
const LABEL_UPLOAD_SUBTITLE = `Supported types are: ${SUPPORTED_FILE_LABEL}. Maximum file size: 10 MB.`;

interface ContextFieldProps {
    value: string | null;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: () => void;
}

const UrlContextField = ({ value, onChange, onBlur }: ContextFieldProps) => {
    const isUrlInvalid = !!value && !urlContextService.isValidUrl(value);
    return (
        <TextField
            fullWidth={true}
            defaultValue={value ?? ""}
            placeholder='Enter URL link here'
            onChange={onChange}
            onBlur={onBlur}
            minRows={1}
            maxRows={3}
            error={isUrlInvalid}
            helperText={isUrlInvalid ? 'Please enter a valid http or https URL.' : ''}
            InputProps={{
                startAdornment: (
                    <InputAdornment position="start">
                        <LinkOutlined aria-label="URL" title="URL" />
                    </InputAdornment>
                )
            }}
        />
    );
};

const TextContextField = ({ value, onChange, onBlur }: ContextFieldProps) => (
    <TextField
        fullWidth={true}
        defaultValue={value ?? ""}
        placeholder='Enter context information here'
        onChange={onChange}
        onBlur={onBlur}
        multiline
        minRows={1}
        maxRows={3}
        InputProps={{
            startAdornment: (
                <InputAdornment position="start">
                    <FontSizeOutlined aria-label="Text" title="Text" />
                </InputAdornment>
            )
        }}
    />
);

interface ContextRowProps {
    index: number;
    context: GrantContext;
    onChange: (index: number, param: GrantContext) => void
    onDelete: (index: number) => void
    onBlur: (context: GrantContext) => void;
    isDone?: boolean;
    isDuplicate?: boolean;
}

const ContextRow = ({ index, context, onChange, onDelete, onBlur, isDone, isDuplicate }: ContextRowProps) => {

    function handleTextChange(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void {
        const revised = { ...context, value: e.target.value };
        delete revised.tokenCount;
        onChange(index, revised);
    }

    return (
        <Stack
            direction={'row'}
            key={index}
            gap={1}
            sx={{
                position: 'relative',
                width: '100%'
            }}
        >
            <Button
                aria-label="remove context"
                color="error"
                onClick={() => onDelete(index)}>
                <DeleteOutlined />
            </Button>
            {(context.type === 'text' || context.type === 'url') && (
                <Box sx={{ flex: 1 }}>
                    {context.type === 'url'
                        ? <UrlContextField value={context.value} onChange={handleTextChange} onBlur={() => onBlur(context)} />
                        : <TextContextField value={context.value} onChange={handleTextChange} onBlur={() => onBlur(context)} />}
                </Box>
            )}
            {(SUPPORTED_FILE_TYPES.includes(context.type)) &&
                <Box sx={{ flex: 1 }}>
                    <FormControl fullWidth={true} error={isDuplicate} sx={{ border: '1px solid', borderColor: isDuplicate ? 'error.main' : isDone ? 'success.main' : 'grey', padding: 2, borderRadius: 1, pr: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                        <FileOutlined aria-label="File" title="File" />
                        <Typography>File: {context.name}</Typography>
                        {isDone && (
                            <Tooltip title="Upload complete">
                                <Box component={CheckCircleOutlined} sx={{ color: 'success.main', ml: 1, fontSize: 18 }} />
                            </Tooltip>
                        )}
                    </FormControl>
                    <FormHelperText error sx={{ ml: 0 }}>
                        {isDuplicate ? DUPLICATE_PROJECT_CONTEXT_ERROR : " "}
                    </FormHelperText>
                </Box>
            }
            <Typography variant="body2" sx={{ alignSelf: 'center', minWidth: 80 }}>
                {getContextTokenLabel(context)}
            </Typography>
        </Stack >
    )
}

type GrantContextEditorProps = {
    onChange: (recipe: GrantRecipe) => void;
    onUploadingChange?: (isUploading: boolean) => void;
    duplicateContextIndexes?: Set<number>;
};

export const GrantContextEditor: React.FC<GrantContextEditorProps> = ({ onChange, onUploadingChange, duplicateContextIndexes = new Set<number>() }) => {
    const grantAiService = Configuration.getInstance().aiService;
    const notifications = useNotifications();

    const { setHelpTopic } = useContext(HelpTopicContext);
    const { setShowHelp } = useHelp();
    const { recipe } = useContext(GrantRecipeContext);
    const contexts = recipe.contexts ?? [];
    const latestRecipe = useRef(recipe);
    latestRecipe.current = recipe;
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const [rowVersion, setRowVersion] = useState(0);
    const [uploadingFileNames, setUploadingFileNames] = useState<Set<string>>(new Set());
    const [doneFileNames, setDoneFileNames] = useState<Set<string>>(new Set());

    const [showUploadDialog, setShowUploadDialog] = useState<boolean>(false);

    async function addContexts(newContexts: GrantContext[]) {
        const revised = [...(contexts ?? []), ...newContexts]
        onChange({ ...recipe, contexts: revised });
    }

    function updateContext(index: number, revised: GrantContext) {
        const revisedContexts = contexts.slice();
        revisedContexts[index] = revised;
        onChange({ ...recipe, contexts: revisedContexts });
    }

    // Count on blur rather than issuing an AI request for every keystroke.
    async function countContextTokens(context: GrantContext) {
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

        const current = latestRecipe.current;
        const index = current.contexts.indexOf(context);
        // Ignore results for contexts that were edited, removed, or loaded from another recipe.
        if (!mounted.current || index < 0 || current.modelType !== modelType) return;
        const revisedContexts = current.contexts.slice();
        const revised = { ...context };
        // Firestore rejects literal `undefined` field values, so omit unavailable counts.
        delete revised.tokenCount;
        if (tokenCount !== null) revised.tokenCount = tokenCount;
        revisedContexts[index] = revised;
        onChange({ ...current, contexts: revisedContexts });
        if (countError) {
            notifications.error(`Could not calculate context token count: ${countError instanceof Error ? countError.message : String(countError)}`);
        }

    }

    function removeContext(index: number) {
        const removed = contexts[index];
        // Index keys must be reset when deletion shifts the remaining uncontrolled fields.
        setRowVersion(version => version + 1);
        const revised = contexts.filter((_, i) => i !== index);
        onChange({ ...recipe, contexts: revised });
        if (removed?.name) {
            setDoneFileNames(prev => {
                const next = new Set(prev);
                next.delete(removed.name as string);
                return next;
            });
        }
    }

    async function handleFileSelection(files: File[] | null) {
        setShowUploadDialog(false);

        if (!files) {
            return;
        }

        const supportedFiles = files.filter(file => {
            try {
                contextFileType(file);
                return true;
            } catch (error) {
                notifications.error(error instanceof Error ? error.message : String(error));
                return false;
            }
        });
        if (supportedFiles.length === 0) return;

        const uploadRecipe = recipe;
        setUploadingFileNames(new Set(supportedFiles.map(file => file.name)));
        onUploadingChange?.(true);
        try {
            const results = await Promise.all(supportedFiles.map(async file => {
                try {
                    const type = contextFileType(file);
                    const { tokenCount } = await processContextFile(file, recipe.modelType);
                    // Normalize MIME metadata for browsers that only provide an extension.
                    const normalizedFile = file.type === type ? file : new File([file], file.name, { type });
                    const context: GrantContext = { type, value: '', name: file.name, file: normalizedFile };
                    if (tokenCount !== null) context.tokenCount = tokenCount;
                    return context;
                } catch (error) {
                    notifications.error(`Could not process ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
                    return null;
                }
            }));
            const newContexts = results.filter((context): context is GrantContext => context !== null);
            const current = latestRecipe.current;
            if (!mounted.current || current.id !== uploadRecipe.id) return;
            onChange({ ...current, contexts: [...(current.contexts ?? []), ...newContexts] });
            setDoneFileNames(prev => new Set([...prev, ...newContexts.map(context => context.name as string)]));
        } finally {
            if (mounted.current) setUploadingFileNames(new Set());
            onUploadingChange?.(false);
        }
    }

    return (
        <Card>
            <CardHeader title={RECIPE_STRINGS.projectContextsTitle}
                subheader={RECIPE_STRINGS.projectContextsSubtext}
                action={
                    <Toolbar disableGutters={true} sx={{ gap: 1 }} >
                        <Button
                            variant="outlined"
                            onClick={() => addContexts([{ type: "url", value: "", name: null }])}
                            startIcon={<PlusOutlined />}
                            sx={{ alignSelf: 'flex-start' }}>
                            URL
                        </Button>
                        <Button
                            variant="outlined"
                            onClick={() => setShowUploadDialog(true)}
                            disabled={uploadingFileNames.size > 0}
                            startIcon={<PlusOutlined />}
                            sx={{ alignSelf: 'flex-start' }}>
                            File
                        </Button>
                        <Button
                            variant="outlined"
                            onClick={() => addContexts([{ type: "text", value: "", name: "", tokenCount: 0 }])}
                            startIcon={<PlusOutlined />}
                            sx={{ alignSelf: 'flex-start' }}>
                            Text
                        </Button>
                    </Toolbar>
                }
                slotProps={{ title: { fontWeight: 600, fontSize: 16 } }}
                avatar={<IconButton
                    onClick={() => { setHelpTopic('Contexts'); setShowHelp(true) }}
                    color="primary"><InfoCircleOutlined /></IconButton>} />
            <CardContent>
                <Stack gap={2}>
                    {(contexts ?? []).map((context, idx) => (
                        <ContextRow
                            key={`${rowVersion}-${idx}`}
                            index={idx}
                            context={context}
                            onChange={updateContext}
                            onBlur={countContextTokens}
                            onDelete={removeContext}
                            isDone={!!context.name && doneFileNames.has(context.name)}
                            isDuplicate={duplicateContextIndexes.has(idx)} />
                    ))}
                    {Array.from(uploadingFileNames).map(name => (
                        <Stack
                            direction="row"
                            key={`uploading-${name}`}
                            gap={1}
                            sx={{ position: 'relative', width: '100%' }}
                        >
                            <Button color="error" disabled><DeleteOutlined /></Button>
                            <FormControl fullWidth sx={{ border: '1px solid', borderBlockColor: 'grey', padding: 2, borderRadius: 1, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                                <Typography>File: {name}</Typography>
                                <CircularProgress size={20} sx={{ ml: 1 }} />
                            </FormControl>
                            <Typography variant="body2" sx={{ alignSelf: 'center', minWidth: 80 }}>
                                Processing...
                            </Typography>
                        </Stack>
                    ))}
                </Stack>
                <FileUploadDialog
                    title={LABEL_UPLOAD_TITLE}
                    subtitle={LABEL_UPLOAD_SUBTITLE}
                    open={showUploadDialog}
                    onChange={(files) => { handleFileSelection(files) }}
                />
            </CardContent>
        </Card>
    );
};
