// @ts-check
/* global tool_transparent_mode:writable, palette:writable, show_font_box:writable */
/* global $canvas_area, $colorbox, $status_area, $toolbox, available_languages, get_iso_language_name, get_language, get_language_emoji, get_language_endonym, localize, magnification, main_canvas, menu_bar, MENU_DIVIDER, redos, selection, set_language, show_grid, show_thumbnail, systemHooks, textbox, undos */
// import { available_languages, get_iso_language_name, get_language, get_language_emoji, get_language_endonym, localize, set_language } from "./app-localization.js";
import { OnCanvasTextBox } from "./OnCanvasTextBox.js";
import { show_edit_colors_window } from "./edit-colors.js";
import { palette_formats } from "./file-format-data.js";
import { show_multi_user_setup_dialog } from "./functions.js";
import { multi_user_available, native_multiplayer } from "./host.js";
import { are_you_sure, change_some_url_params, change_url_param, choose_file_to_paste, clear, delete_selection, deselect, edit_copy, edit_cut, edit_paste, file_load_from_url, file_new, file_open, file_print, file_save, file_save_as, image_attributes, image_flip_and_rotate, image_invert_colors, image_stretch_and_skew, redo, render_history_as_gif, sanity_check_blob, save_selection_to_file, select_all, set_magnification, show_about_paint, show_custom_zoom_window, show_document_history, show_file_format_errors, show_news, toggle_grid, toggle_thumbnail, undo, view_bitmap } from "./functions.js";
import { show_page_history } from "./page-history.js";
import { has_reference_image, is_reference_image_visible, load_reference_image, remove_reference_image, show_reference_image_opacity_window, toggle_reference_image } from "./reference-image.js";
import { show_help } from "./help.js";
import { is_ai_mode_active, start_ai_mode, toggle_ai_mode } from "./ai-mode.js";
import { show_enhance_dialog } from "./ai-enhance.js";
import { content_aware_fill } from "./ai-content-aware-fill.js";
import { show_prompt_box } from "./ai-prompt.js";
import { is_assistant_visible, toggle_assistant } from "./ai-assistant.js";
import { is_blue_screen_brush_active, toggle_blue_screen_brush } from "./blue-screen-brush.js";
import { show_defragment_dialog } from "./defragment.js";
import { show_paint_plus } from "./paint-plus.js";
import { show_terms_of_service } from "./terms-of-service.js";
import { simulateRandomGesturesPeriodically, simulatingGestures, stopSimulatingGestures } from "./simulate-random-gestures.js";
import { crop_to_selection } from "./crop.js";
import { invert_selection } from "./selection-menu.js";
import { colors_of_the_wind, connect_mental_imagery, do_taxes, page_doctor, send_help, show_attitude_coach } from "./menu-jokes.js";
import {
	apply_auto_contrast, apply_deep_fry, apply_emboss, apply_film_1998, apply_find_edges, apply_grayscale, apply_lens_flare, apply_sepia, fix_everything,
	show_add_noise, show_blur, show_brightness_contrast, show_hue_saturation, show_make_it_pop, show_opacity, show_posterize, show_sharpen, show_threshold
} from "./adjustments.js";
import { $G, get_rgba_from_color, is_discord_embed, load_anypalette } from "./helpers.js";
import { show_imgur_uploader } from "./imgur.js";
import { export_collage_gif } from "./gif-export.js";
import { is_gif_picker_open, toggle_gif_picker } from "./gif-picker.js";
import { is_layers_window_open, toggle_layers_window } from "./layers-window.js";
import { open_live_page, publish_current_page, show_my_site_dialog, show_new_page_prompt, show_new_site_dialog, show_sign_in_dialog, sign_out, switch_site } from "./my-site.js";
import { show_site_view } from "./site-button.js";
import { current_site_page } from "./share.js";
import { has_account, is_signed_in } from "./site-publish.js";
import { is_live_sync_enabled, live_sync_state, set_live_sync_enabled } from "./live-session.js";
import { show_share_dialog } from "./share.js";
import { BLOCK_KINDS, add_block, copy_section_link, delete_selected_block, edit_selected_block, flatten_block, flatten_blocks, get_blocks, get_selected_block, is_editing_block, reorder_block, show_block_html_dialog, show_block_properties_dialog, show_text_link_dialog } from "./blocks.js";
import { show_page_properties_dialog } from "./page-properties.js";
import { PHONE_WIDTH, fit_page_width, make_page_longer, make_page_shorter, set_page_width } from "./page-scroll.js";
import { is_pan_joystick_shown, toggle_pan_joystick } from "./pan-joystick.js";
import { PAGE_WIDTH } from "./site-constants.js";
import { get_tool_by_id } from "./functions.js";
import { manage_storage } from "./manage-storage.js";
import { showMessageBox } from "./msgbox.js";
import { speech_recognition_active, speech_recognition_available } from "./speech-recognition.js";
import { get_theme, set_theme } from "./theme.js";
import { has_linkable_element, show_element_link_dialog } from "./element-link.js";
import { flatten_stickers, flip_selected_sticker, get_selected_sticker, get_stickers, make_sticker_from_selection, rotate_selected_sticker, show_rotate_sticker_dialog } from "./stickers.js";
import { flatten_text_layers, get_text_layers } from "./text-layers.js";

/** File > Save as Web Page: the regular Save As flow, preselecting the collage web page format. */
function save_collage_as_web_page() {
	file_save_as(undefined, false, "text/html");
}

const looksLikeChrome = !!(window.chrome && (window.chrome.loadTimes || window.chrome.csi));
// NOTE: Microsoft Edge includes window.chrome.app
// (also this browser detection logic could likely use some more nuance)

/** Multi-user sessions (sessions.js) are for plain pictures: a site's page is already shared live with its editors (live-session.js). */
const can_start_multi_user = () => !is_discord_embed && !live_sync_state().room;

/** @type {OSGUITopLevelMenus} */
const menus = {
	[localize("&File")]: [
		{
			label: localize("&New"),
			...shortcut(window.is_electron_app ? "Ctrl+N" : "Ctrl+Alt+N"), // Ctrl+N opens a new browser window
			speech_recognition: [
				"new", "new file", "new document", "create new document", "create a new document", "start new document", "start a new document",
			],
			action: () => { file_new(); },
			description: localize("Creates a new document."),
		},
		{
			label: localize("&Open"),
			...shortcut("Ctrl+O"),
			speech_recognition: [
				"open", "open document", "open file", "open an image file", "open a document", "open a file",
				"load document", "load a document", "load an image file", "load an image",
				"show file picker", "show file chooser", "show file browser", "show finder",
				"browser for file", "browse for a file", "browse for an image", "browse for an image file",
			],
			action: () => { file_open(); },
			description: localize("Opens an existing document."),
		},
		{
			label: localize("&Save"),
			...shortcut("Ctrl+S"),
			speech_recognition: [
				"save", "save document", "save file", "save image", "save picture", "save image file",
				// "save a document", "save a file", "save an image", "save an image file", // too "save as"-like
				"save the document", "save the file", "save the image", "save the image file",

				"download", "download document", "download file", "download image", "download picture", "download image file",
				"download the document", "download the file", "download the image", "download the image file",
			],
			action: () => { file_save(); },
			description: localize("Saves the active document."),
		},
		{
			label: localize("Save &As"),
			// in mspaint, no shortcut is listed; it supports F12 (but in a browser that opens the dev tools)
			// it doesn't support Ctrl+Shift+S but that's a good & common modern shortcut
			...shortcut("Ctrl+Shift+S"),
			speech_recognition: [
				// this is ridiculous
				// this would be really simple in JSGF format
				"save as", "save as a new file", "save as a new picture", "save as a new image", "save a new file", "save new file",
				"save a new document", "save a new image file", "save a new image", "save a new picture",
				"save as a copy", "save a copy", "save as copy", "save under a new name", "save with a new name",
				"save document as a copy", "save document copy", "save document as copy", "save document under a new name", "save document with a new name",
				"save image as a copy", "save image copy", "save image as copy", "save image under a new name", "save image with a new name",
				"save file as a copy", "save file copy", "save file as copy", "save file under a new name", "save file with a new name",
				"save image file as a copy", "save image file copy", "save image file as copy", "save image file under a new name", "save image file with a new name",
			],
			action: () => { file_save_as(); },
			description: localize("Saves the active document with a new name."),
		},
		{
			label: localize("Save as Animated &GIF..."),
			speech_recognition: [
				"save as animated gif", "save as an animated gif", "export animated gif", "export as animated gif", "export gif", "render animated gif", "make an animated gif",
			],
			action: () => { export_collage_gif(); },
			description: localize("Saves the picture and its stickers as a looping animated GIF."),
		},
		{
			label: localize("Save as Web Page (&HTML)..."),
			speech_recognition: [
				"save as web page", "save as html", "save as a web page", "export web page", "export html", "export as html",
			],
			action: () => { save_collage_as_web_page(); },
			description: localize("Saves the picture and its stickers as a web page, with the stickers still animating."),
		},
		MENU_DIVIDER,
		{
			label: localize("&Publish..."),
			speech_recognition: ["publish", "publish page", "publish this page", "publish to my site", "put this on my site", "put this on the web", "save to my site", "save to the web"],
			action: () => { publish_current_page("menu"); },
			description: localize("Puts this page on the web (picture, elements, GIFs, text). Signs you in and names your site on the way, if need be. Ctrl+S once it's up."),
		},
		{
			label: localize("Sign &In..."),
			speech_recognition: ["sign in", "sign in to my site", "log in", "log in to my site", "sign into my site"],
			action: () => { show_sign_in_dialog(); },
			description: localize("Signs in with Google, or with a site's name and password."),
		},
		{
			label: localize("M&y Site..."),
			speech_recognition: ["my site", "open my site", "show my site", "my files", "site files", "open from my site", "open a page from my site", "manage my site"],
			action: () => { show_my_site_dialog(); },
			description: localize("Shows the pages and files on your site: open a page, make a new one, upload, delete."),
		},
		{
			label: localize("Sha&re Page..."),
			speech_recognition: ["share", "share page", "share this page", "share link", "qr code", "invite someone", "invite a friend", "let someone join"],
			action: () => { show_share_dialog(); },
			description: localize("Shows a link and QR code anyone can use to draw on this page with you, right away."),
		},
		MENU_DIVIDER,
		{
			label: localize("&Load From URL"),
			// shortcut: "", // no shortcut: Ctrl+L is taken, and you can paste a URL with Ctrl+V, so it's not really needed
			speech_recognition: [
				"load from url",
				"load from a url",
				"load from address",
				"load from an address",
				"load from a web address",
				// this is ridiculous
				// this would be really simple in JSGF format
				"load an image from a URL",
				"load an image from an address",
				"load an image from a web address",
				"load image from a URL",
				"load image from an address",
				"load image from a web address",
				"load an image from URL",
				"load an image from address",
				"load an image from web address",
				"load image from URL",
				"load image from address",
				"load image from web address",

				"load an picture from a URL",
				"load an picture from an address",
				"load an picture from a web address",
				"load picture from a URL",
				"load picture from an address",
				"load picture from a web address",
				"load an picture from URL",
				"load an picture from address",
				"load an picture from web address",
				"load picture from URL",
				"load picture from address",
				"load picture from web address",
			],
			action: () => { file_load_from_url(); },
			description: localize("Opens an image from the web."),
		},
		{
			label: localize("&Upload To Imgur"),
			speech_recognition: [
				"upload to imgur", "upload image to imgur", "upload picture to imgur",
			],
			action: () => {
				// include the selection in the saved image
				deselect();

				main_canvas.toBlob((blob) => {
					sanity_check_blob(blob, () => {
						show_imgur_uploader(blob);
					});
				});
			},
			description: localize("Uploads the active document to Imgur"),
		},
		MENU_DIVIDER,
		{
			label: localize("Manage Storage"),
			speech_recognition: [
				"manage storage", "show storage", "open storage window", "manage sessions", "show sessions", "show local sessions", "local sessions", "storage manager", "show storage manager", "open storage manager",
				"show autosaves", "show saves", "show saved documents", "show saved files", "show saved pictures", "show saved images", "show local storage",
				"autosaves", "autosave", "saved documents", "saved files", "saved pictures", "saved images", "local storage",
			],
			action: () => { manage_storage(); },
			description: localize("Manages storage of previously created or opened pictures."),
		},
		MENU_DIVIDER,
		{
			label: localize("Print Pre&view"),
			speech_recognition: [
				"preview print", "print preview", "show print preview", "show preview of print",
			],
			action: () => {
				file_print();
			},
			description: localize("Prints the active document and sets printing options."),
			//description: localize("Displays full pages."),
		},
		{
			label: localize("Page Se&tup"),
			speech_recognition: [
				"setup page for print", "setup page for printing", "set-up page for print", "set-up page for printing", "set up page for print", "set up page for printing",
				"page setup", "printing setup", "page set-up", "printing set-up", "page set up", "printing set up",
			],
			action: () => {
				file_print();
			},
			description: localize("Prints the active document and sets printing options."),
			//description: localize("Changes the page layout."),
		},
		{
			label: localize("&Print"),
			...shortcut("Ctrl+P"), // relies on browser's print shortcut being Ctrl+P
			speech_recognition: [
				"print", "send to printer", "show print dialog",
				"print page", "print image", "print picture", "print drawing",
				"print out page", "print out image", "print out picture", "print out drawing",
				"print out the page", "print out the image", "print out the picture", "print out the drawing",

				"send page to printer", "send image to printer", "send picture to printer", "send drawing to printer",
				"send page to the printer", "send image to the printer", "send picture to the printer", "send drawing to the printer",
				"send the page to the printer", "send the image to the printer", "send the picture to the printer", "send the drawing to the printer",
				"send the page to printer", "send the image to printer", "send the picture to printer", "send the drawing to printer",
			],
			action: () => {
				file_print();
			},
			description: localize("Prints the active document and sets printing options."),
		},
		MENU_DIVIDER,
		{
			label: localize("Set As &Wallpaper (Tiled)"),
			speech_recognition: [
				"set as wallpaper",
				"set as wallpaper tiled",
				"set image as wallpaper tiled", "set picture as wallpaper tiled", "set drawing as wallpaper tiled",
				"use as wallpaper tiled",
				"use image as wallpaper tiled", "use picture as wallpaper tiled", "use drawing as wallpaper tiled",
				"tile image as wallpaper", "tile picture as wallpaper", "tile drawing as wallpaper",
			],
			action: () => { systemHooks.setWallpaperTiled(main_canvas); },
			description: localize("Tiles this bitmap as the desktop background."),
		},
		{
			label: "Tax&es...",
			speech_recognition: ["taxes", "do my taxes", "file taxes", "file my taxes", "tax return", "do taxes"],
			action: () => { do_taxes(); },
			description: "Prepares and files your taxes. Refunds not included.",
		},
		{
			label: localize("Set As Wallpaper (&Centered)"), // in mspaint it's Wa&llpaper
			speech_recognition: [
				"set as wallpaper centered",
				"set image as wallpaper centered", "set picture as wallpaper centered", "set drawing as wallpaper centered",
				"use as wallpaper centered",
				"use image as wallpaper centered", "use picture as wallpaper centered", "use drawing as wallpaper centered",
				"center image as wallpaper", "center picture as wallpaper", "center drawing as wallpaper",
			],
			action: () => { systemHooks.setWallpaperCentered(main_canvas); },
			description: localize("Centers this bitmap as the desktop background."),
		},
		MENU_DIVIDER,
		{
			label: localize("Recent File"),
			enabled: false, // @TODO for desktop app
			description: localize(""),
		},
		MENU_DIVIDER,
		{
			label: localize("E&xit"),
			...shortcut(window.is_electron_app ? "Alt+F4" : ""), // Alt+F4 closes the browser window (in most window managers)
			speech_recognition: [
				"exit application", "exit paint", "close paint window",
			],
			action: () => {
				are_you_sure(() => {
					if (is_discord_embed) {
						// For the Discord Activity, there doesn't seem to be an API to exit the activity.
						showMessageBox({
							message: "Click the Leave Activity button in Discord to exit.",
						});
						return;
					}

					// Note: For a Chrome PWA, window.close() is allowed only if there is only one history entry.
					// I could make it try to close the window and then navigate to the official web desktop if it fails,
					// but that would be inconsistent, as it wouldn't close the window after using File > New or File > Open.
					// I could make it so that it uses replaceState when opening a new document (starting a new session);
					// that would prevent you from using Alt+Left to go back to the previous document, but that may be acceptable
					// for a desktop app experience, where the back button is already hidden.
					// That said, if you just installed the PWA, it will have history already (even if just the New Tab page),
					// as the tab is converted to a window, and in that case,
					// it would be unable to close, again being inconsistent, but less so.
					// (If on PWA install, the app could open a fresh new window and close itself, it could work from the start,
					// but if we try to do that, we'll be back at square one, trying to close a window with history.)
					try {
						// API contract is containing page can override window.close()
						// Note that e.g. (()=>{}).bind().toString() gives "function () { [native code] }"
						// so the window.close() must not use bind() (not that that's common practice anyway)
						const close_overridden = frameElement && window.close && !/\{\s*\[native code\]\s*\}/.test(window.close.toString());
						if (close_overridden || window.is_electron_app) {
							window.close();
							return;
						}
					} catch (_error) {
						// In a cross-origin iframe, most likely
						// @TODO: establish postMessage API
					}
					// In a cross-origin iframe, or same origin but without custom close(), or top level:
					// Not all browsers support close() for closing a tab,
					// so redirect instead. Exit to the official web desktop.
					// @ts-ignore
					window.location = "https://98.js.org/";
				});
			},
			description: localize("Quits Paint."),
		},
	],
	[localize("&Edit")]: [
		{
			label: localize("&Undo"),
			...shortcut("Ctrl+Z"),
			speech_recognition: [
				"undo", "undo that",
			],
			enabled: () => undos.length >= 1,
			action: () => { undo(); },
			description: localize("Undoes the last action."),
		},
		{
			label: localize("&Repeat"),
			...shortcut("F4"), // also supported: Ctrl+Shift+Z, Ctrl+Y
			speech_recognition: [
				"repeat", "redo",
			],
			enabled: () => redos.length >= 1,
			action: () => { redo(); },
			description: localize("Redoes the previously undone action."),
		},
		{
			label: localize("&History"),
			...shortcut("Ctrl+Shift+Y"),
			speech_recognition: [
				"show history", "history",
			],
			action: () => { show_document_history(); },
			description: localize("Shows the document history and lets you navigate to states not accessible with Undo or Repeat."),
		},
		{
			label: localize("Pa&ge History..."),
			speech_recognition: [
				"show page history", "page history", "show the page's history", "show everyone's changes",
			],
			action: () => { show_page_history(); },
			description: localize("Shows every change to this page by everyone editing it, and lets you go back to any version."),
		},
		MENU_DIVIDER,
		{
			label: localize("Cu&t"),
			...shortcut("Ctrl+X"),
			speech_recognition: [
				"cut", "cut selection", "cut selection to clipboard", "cut the selection", "cut the selection to clipboard", "cut the selection to the clipboard",
			],
			enabled: () =>
				// @TODO: support cutting text with this menu item as well (e.g. for the text tool)
				!!selection,
			action: () => {
				edit_cut(true);
			},
			description: localize("Cuts the selection and puts it on the Clipboard."),
		},
		{
			label: localize("&Copy"),
			...shortcut("Ctrl+C"),
			speech_recognition: [
				"copy", "copy selection", "copy selection to clipboard", "copy the selection", "copy the selection to clipboard", "copy the selection to the clipboard",
			],
			enabled: () =>
				// @TODO: support copying text with this menu item as well (e.g. for the text tool)
				!!selection,
			action: () => {
				edit_copy(true);
			},
			description: localize("Copies the selection and puts it on the Clipboard."),
		},
		{
			label: localize("&Paste"),
			...shortcut("Ctrl+V"),
			speech_recognition: [
				"paste", "paste from clipboard", "paste from the clipboard", "insert clipboard", "insert clipboard contents", "insert the contents of the clipboard", "paste what's on the clipboard",
			],
			enabled: () =>
				// @TODO: disable if nothing in clipboard or wrong type (if we can access that)
				true,
			action: () => {
				edit_paste(true);
			},
			description: localize("Inserts the contents of the Clipboard."),
		},
		{
			label: localize("C&lear Selection"),
			...shortcut("Del"),
			speech_recognition: [
				"delete", "clear selection", "delete selection", "delete selected", "delete selected area", "clear selected area", "erase selected", "erase selected area",
			],
			enabled: () => !!selection,
			action: () => { delete_selection(); },
			description: localize("Deletes the selection."),
		},
		{
			label: localize("Select &All"),
			...shortcut("Ctrl+A"),
			speech_recognition: [
				"select all", "select everything",
				"select the whole image", "select the whole picture", "select the whole drawing", "select the whole canvas", "select the whole document",
				"select the entire image", "select the entire picture", "select the entire drawing", "select the entire canvas", "select the entire document",
			],
			action: () => { select_all(); },
			description: localize("Selects everything."),
		},
		{
			label: localize("&Invert Selection"),
			speech_recognition: [
				"invert selection", "invert the selection", "inverse selection", "select everything else", "select the rest", "select everything but the selection",
			],
			enabled: () => !!selection,
			action: () => { invert_selection(); },
			description: localize("Selects everything that isn't selected."),
		},
		{
			label: localize("Add Link to &Element..."),
			speech_recognition: ["add link", "add a link", "add link to element", "make it a link", "make this a link", "link this", "set link", "edit link", "remove link"],
			enabled: () => has_linkable_element(),
			action: () => { show_element_link_dialog(); },
			description: localize("Makes the selected sticker or text a link, or removes its link."),
		},
		MENU_DIVIDER,
		{
			label: `${localize("C&opy To")}...`,
			speech_recognition: [
				"copy to file", "copy selection to file", "copy selection to a file", "save selection",
				"save selection as file", "save selection as image", "save selection as picture", "save selection as image file", "save selection as document",
				"save selection as a file", "save selection as a image", "save selection as a picture", "save selection as a image file", "save selection as a document",
				"save selection to file", "save selection to image", "save selection to picture", "save selection to image file", "save selection to document",
				"save selection to a file", "save selection to a image", "save selection to a picture", "save selection to a image file", "save selection to a document",
			],
			enabled: () => !!selection,
			action: () => { save_selection_to_file(); },
			description: localize("Copies the selection to a file."),
		},
		{
			label: `${localize("Paste &From")}...`,
			speech_recognition: [
				"paste a file", "paste from a file", "insert a file", "insert an image file",
			],
			action: () => { choose_file_to_paste(); },
			description: localize("Pastes a file into the selection."),
		},
	],
	[localize("&View")]: [
		{
			label: localize("&Tool Box"),
			...shortcut(window.is_electron_app ? "Ctrl+T" : ""), // Ctrl+T opens a new browser tab, Ctrl+Alt+T opens a Terminal in Ubuntu, and Ctrl+Shift+Alt+T feels silly.
			speech_recognition: [
				"toggle tool box", "toggle tools box", "toggle toolbox", "toggle tool palette", "toggle tools palette",
				// @TODO: hide/show
			],
			checkbox: {
				toggle: () => {
					$toolbox.toggle();
				},
				check: () => $toolbox.is(":visible"),
			},
			description: localize("Shows or hides the tool box."),
		},
		{
			label: localize("&Color Box"),
			...shortcut("Ctrl+L"), // focuses browser address bar, but Firefox and Chrome both allow overriding the default behavior
			speech_recognition: [
				"toggle color box", "toggle colors box", "toggle palette", "toggle color palette", "toggle colors palette",
				// @TODO: hide/show
			],
			checkbox: {
				toggle: () => {
					$colorbox.toggle();
				},
				check: () => $colorbox.is(":visible"),
			},
			description: localize("Shows or hides the color box."),
		},
		{
			label: localize("&Status Bar"),
			speech_recognition: [
				"toggle status bar", "toggle status text", "toggle status area", "toggle status indicator",
				// @TODO: hide/show
			],
			checkbox: {
				toggle: () => {
					$status_area.toggle();
				},
				check: () => $status_area.is(":visible"),
			},
			description: localize("Shows or hides the status bar."),
		},
		{
			label: localize("T&ext Toolbar"),
			speech_recognition: [
				"toggle text toolbar", "toggle font toolbar", "toggle text tool bar", "toggle font tool bar",
				"toggle font box", "toggle fonts box", "toggle text options box", "toggle text tool options box", "toggle font options box",
				"toggle font window", "toggle fonts window", "toggle text options window", "toggle text tool options window", "toggle font options window",
				// @TODO: hide/show
			],
			enabled: () => !!textbox,
			checkbox: {
				toggle: () => {
					show_font_box = !show_font_box;
					// Without converting `textbox` to boolean, toggle() would be treated as the no-arguments version when `textbox` is null.
					OnCanvasTextBox.$fontbox?.toggle(!!textbox && show_font_box);
				},
				check: () => show_font_box,
			},
			description: localize("Shows or hides the text toolbar."),
		},
		{
			label: localize("&Layers"),
			speech_recognition: ["layers", "show layers", "hide layers", "layers window", "toggle layers", "show the layers window", "hide the layers window"],
			checkbox: {
				toggle: () => { toggle_layers_window(); },
				check: () => is_layers_window_open(),
			},
			description: localize("Shows or hides the Layers window: stickers and web text above the picture."),
		},
		{
			label: localize("&GIF Picker"),
			speech_recognition: ["gif picker", "find gifs", "search gifs", "show gif picker", "hide gif picker", "gifcities", "open gif picker"],
			checkbox: {
				toggle: () => { toggle_gif_picker(); },
				check: () => is_gif_picker_open(),
			},
			description: localize("Shows or hides the GIF picker: search GifCities and add animated stickers."),
		},
		{
			label: localize("Pan &Joystick"),
			speech_recognition: ["joystick", "pan joystick", "show joystick", "hide joystick", "toggle joystick"],
			checkbox: {
				toggle: () => { toggle_pan_joystick(); },
				check: () => is_pan_joystick_shown(),
			},
			description: localize("Shows or hides the joystick for scrolling the page (on by default on touch screens)."),
		},
		{
			label: localize("Live S&ync"),
			speech_recognition: ["live sync", "toggle live sync", "turn on live sync", "turn off live sync", "collaborate", "multiplayer", "edit together"],
			checkbox: {
				toggle: () => { set_live_sync_enabled(!is_live_sync_enabled()); },
				check: () => is_live_sync_enabled(),
			},
			description: localize("Keeps a page you're editing in sync with your site's live room, so it's the same everywhere you sign in and others can edit with you."),
		},
		{
			label: localize("Live &Page"),
			speech_recognition: ["live page", "view live page", "open live page", "preview", "preview page", "view my page", "open my page", "show the published page"],
			action: () => { open_live_page(); },
			description: localize("Opens the published page of your site in a new tab."),
		},
		MENU_DIVIDER,
		{
			label: localize("&Zoom"),
			submenu: [
				{
					label: localize("&Normal Size"),
					...shortcut(window.is_electron_app ? "Ctrl+PgUp" : ""), // Ctrl+PageUp cycles thru browser tabs in Chrome & Firefox; can be overridden in Chrome in fullscreen only
					speech_recognition: [
						"reset zoom", "zoom to normal size",
						"zoom to 100%", "set zoom to 100%", "set zoom 100%",
						"zoom to 1x", "set zoom to 1x", "set zoom 1x",
						"zoom level to 100%", "set zoom level to 100%", "set zoom level 100%",
						"zoom level to 1x", "set zoom level to 1x", "set zoom level 1x",
					],
					description: localize("Zooms the picture to 100%."),
					enabled: () => magnification !== 1,
					action: () => {
						set_magnification(1);
					},
				},
				{
					label: localize("&Large Size"),
					...shortcut(window.is_electron_app ? "Ctrl+PgDn" : ""), // Ctrl+PageDown cycles thru browser tabs in Chrome & Firefox; can be overridden in Chrome in fullscreen only
					speech_recognition: [
						"zoom to large size",
						"zoom to 400%", "set zoom to 400%", "set zoom 400%",
						"zoom to 4x", "set zoom to 4x", "set zoom 4x",
						"zoom level to 400%", "set zoom level to 400%", "set zoom level 400%",
						"zoom level to 4x", "set zoom level to 4x", "set zoom level 4x",
					],
					description: localize("Zooms the picture to 400%."),
					enabled: () => magnification !== 4,
					action: () => {
						set_magnification(4);
					},
				},
				{
					label: localize("Zoom To &Window"),
					speech_recognition: [
						"zoom to window", "zoom to view",
						"zoom to fit",
						"zoom to fit within window", "zoom to fit within view",
						"zoom to fit within the window", "zoom to fit within the view",
						"zoom to fit in window", "zoom to fit in view",
						"zoom to fit in the window", "zoom to fit in the view",
						"auto zoom", "fit zoom",
						"zoom to max", "zoom to maximum", "zoom to max size", "zoom to maximum size",
						"zoom so canvas fits", "zoom so picture fits", "zoom so image fits", "zoom so document fits",
						"zoom so whole canvas is visible", "zoom so whole picture is visible", "zoom so whole image is visible", "zoom so whole document is visible",
						"zoom so the whole canvas is visible", "zoom so the whole picture is visible", "zoom so the whole image is visible", "zoom so the whole document is visible",

						"fit to window", "fit to view", "fit in window", "fit in view", "fit within window", "fit within view",
						"fit picture to window", "fit picture to view", "fit picture in window", "fit picture in view", "fit picture within window", "fit picture within view",
						"fit image to window", "fit image to view", "fit image in window", "fit image in view", "fit image within window", "fit image within view",
						"fit canvas to window", "fit canvas to view", "fit canvas in window", "fit canvas in view", "fit canvas within window", "fit canvas within view",
						"fit document to window", "fit document to view", "fit document in window", "fit document in view", "fit document within window", "fit document within view",
					],
					description: localize("Zooms the picture to fit within the view."),
					action: () => {
						const rect = $canvas_area[0].getBoundingClientRect();
						const margin = 30; // leave a margin so scrollbars won't appear
						let mag = Math.min(
							(rect.width - margin) / main_canvas.width,
							(rect.height - margin) / main_canvas.height,
						);
						// round to an integer percent for the View > Zoom > Custom... dialog, which shows non-integers as invalid
						mag = Math.floor(100 * mag) / 100;
						set_magnification(mag);
					},
				},
				{
					label: `${localize("C&ustom")}...`,
					description: localize("Zooms the picture."),
					speech_recognition: [
						"zoom custom", "custom zoom", "set custom zoom", "set custom zoom level", "zoom to custom level", "zoom to custom", "zoom level", "set zoom level",
					],
					action: () => { show_custom_zoom_window(); },
				},
				MENU_DIVIDER,
				{
					label: localize("Show &Grid"),
					...shortcut("Ctrl+G"),
					speech_recognition: [
						"toggle show grid",
						"toggle grid", "toggle gridlines", "toggle grid lines", "toggle grid cells",
						// @TODO: hide/show
					],
					enabled: () => magnification >= 4,
					checkbox: {
						toggle: () => { toggle_grid(); },
						check: () => show_grid,
					},
					description: localize("Shows or hides the grid."),
				},
				{
					label: localize("Show T&humbnail"),
					speech_recognition: [
						"toggle show thumbnail",
						"toggle thumbnail", "toggle thumbnail view", "toggle thumbnail box", "toggle thumbnail window",
						"toggle preview", "toggle image preview", "toggle picture preview",
						"toggle picture in picture", "toggle picture in picture view", "toggle picture in picture box", "toggle picture in picture window",
						// @TODO: hide/show
					],
					checkbox: {
						toggle: () => { toggle_thumbnail(); },
						check: () => show_thumbnail,
					},
					description: localize("Shows or hides the thumbnail view of the picture."),
				},
			],
		},
		{
			emoji_icon: "📷",
			label: localize("&Reference Image"),
			submenu: [
				{
					label: localize("&Load Reference Image") + "...",
					speech_recognition: [
						"load reference image", "load reference", "load a reference image",
						"open reference image", "open reference", "import reference image",
						"load tracing image", "trace an image", "trace over an image",
					],
					action: () => { load_reference_image(); },
					description: localize("Shows a picture over the canvas to trace over. It isn't part of your picture."),
				},
				{
					label: localize("&Show Reference Image"),
					speech_recognition: [
						"toggle reference image", "toggle reference",
						"show reference image", "show reference",
						"hide reference image", "hide reference",
					],
					enabled: () => has_reference_image(),
					checkbox: {
						toggle: () => { toggle_reference_image(); },
						check: () => is_reference_image_visible(),
					},
					description: localize("Shows or hides the reference image."),
				},
				{
					label: localize("Reference Image &Opacity") + "...",
					speech_recognition: [
						"reference image opacity", "reference opacity", "change reference image opacity",
						"reference image transparency", "fade reference image",
					],
					enabled: () => has_reference_image(),
					action: () => { show_reference_image_opacity_window(); },
					description: localize("Changes how faded the reference image is."),
				},
				{
					label: localize("Re&move Reference Image"),
					speech_recognition: [
						"remove reference image", "remove reference",
						"delete reference image", "clear reference image",
					],
					enabled: () => has_reference_image(),
					action: () => { remove_reference_image(); },
					description: localize("Removes the reference image."),
				},
			],
		},
		{
			label: localize("&View Bitmap"),
			...shortcut("Ctrl+F"),
			speech_recognition: [
				"view bitmap", "show bitmap",
				"fullscreen", "full-screen", "full screen",
				"show picture fullscreen", "show picture full-screen", "show picture full screen",
				"show image fullscreen", "show image full-screen", "show image full screen",
				// @TODO: exit fullscreen
			],
			action: () => { view_bitmap(); },
			description: localize("Displays the entire picture."),
		},
		MENU_DIVIDER,
		{
			label: localize("&Fullscreen"),
			...shortcut("F11"), // relies on browser's shortcut
			speech_recognition: [
				// won't work with speech recognition, needs a user gesture
			],
			enabled: () => Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled),
			checkbox: {
				check: () => Boolean(document.fullscreenElement || document.webkitFullscreenElement),
				toggle: () => {
					if (document.fullscreenElement || document.webkitFullscreenElement) {
						if (document.exitFullscreen) {
							document.exitFullscreen();
						} else if (document.webkitExitFullscreen) {
							document.webkitExitFullscreen();
						}
					} else {
						if (document.documentElement.requestFullscreen) {
							document.documentElement.requestFullscreen();
						} else if (document.documentElement.webkitRequestFullscreen) {
							document.documentElement.webkitRequestFullscreen();
						}
					}
					// check() would need to be async or faked with a timeout,
					// if the menus stayed open. @TODO: make all checkboxes close menus
					menu_bar.closeMenus();
				},
			},
			description: localize("Makes the application take up the entire screen."),
		},
	],
	[localize("&Image")]: [
		// @TODO: speech recognition: terms that apply to selection
		{
			label: localize("&Flip/Rotate"),
			...shortcut((window.is_electron_app && !window.electron_is_dev) ? "Ctrl+R" : "Ctrl+Alt+R"), // Ctrl+R reloads the browser tab (or Electron window in dev mode via electron-debug)
			speech_recognition: [
				"flip",
				"rotate",
				"flip/rotate", "flip slash rotate", "flip and rotate", "flip or rotate", "flip rotate",
				// @TODO: parameters to command
			],
			action: () => { image_flip_and_rotate(); },
			description: localize("Flips or rotates the picture or a selection."),
		},
		{
			label: localize("&Stretch/Skew"),
			...shortcut(window.is_electron_app ? "Ctrl+W" : "Ctrl+Alt+W"), // Ctrl+W closes the browser tab
			speech_recognition: [
				"stretch", "scale", "resize image",
				"skew",
				"stretch/skew", "stretch slash skew", "stretch and skew", "stretch or skew", "stretch skew",
				// @TODO: parameters to command
			],
			action: () => { image_stretch_and_skew(); },
			description: localize("Stretches or skews the picture or a selection."),
		},
		{
			label: localize("Cro&p to Selection"),
			...shortcut("Ctrl+Shift+X"),
			speech_recognition: [
				"crop", "crop to selection", "crop the picture", "crop the image", "trim to selection", "keep only the selection",
			],
			enabled: () => !!selection,
			action: () => { crop_to_selection(); },
			description: localize("Cuts the picture down to the selection."),
		},
		{
			label: localize("&Invert Colors"),
			...shortcut("Ctrl+I"),
			speech_recognition: [
				"invert",
				"invert colors",
				"invert image", "invert picture", "invert drawing",
				"invert image colors", "invert picture colors", "invert drawing colors",
				"invert colors of image", "invert colors of picture", "invert colors of drawing",
			],
			action: () => { image_invert_colors(); },
			description: localize("Inverts the colors of the picture or a selection."),
		},
		{
			label: "Defra&gment Canvas...",
			speech_recognition: [
				"defragment", "defragment canvas", "defrag", "defragment picture", "defragment image", "sort pixels", "optimize picture",
			],
			action: () => { show_defragment_dialog(); },
			description: "Rearranges the picture's pixels so they're stored together, for faster access.",
		},
		{
			label: "Men&tal...",
			speech_recognition: ["mental", "mental image", "mental imagery", "connect with my mental imagery", "imagine"],
			action: () => { connect_mental_imagery(); },
			description: "Connects with your mental imagery.",
		},
		{
			label: localize("Flip Sticker &Horizontal"),
			speech_recognition: ["flip sticker", "flip sticker horizontal", "flip sticker horizontally", "mirror sticker"],
			enabled: () => !!get_selected_sticker(),
			action: () => { flip_selected_sticker("x"); },
			description: localize("Flips the selected sticker horizontally."),
		},
		{
			label: localize("Flip Sticker &Vertical"),
			speech_recognition: ["flip sticker vertical", "flip sticker vertically"],
			enabled: () => !!get_selected_sticker(),
			action: () => { flip_selected_sticker("y"); },
			description: localize("Flips the selected sticker vertically."),
		},
		{
			label: localize("&Rotate Sticker Right"),
			speech_recognition: ["rotate sticker", "rotate sticker right", "rotate sticker clockwise", "turn sticker right", "turn the sticker"],
			enabled: () => !!get_selected_sticker(),
			action: () => { rotate_selected_sticker(90); },
			description: localize("Rotates the selected sticker 90 degrees clockwise (Ctrl+.)."),
		},
		{
			label: localize("Rotate Sticker &Left"),
			speech_recognition: ["rotate sticker left", "rotate sticker counterclockwise", "rotate sticker counter clockwise", "turn sticker left"],
			enabled: () => !!get_selected_sticker(),
			action: () => { rotate_selected_sticker(-90); },
			description: localize("Rotates the selected sticker 90 degrees counterclockwise (Ctrl+,)."),
		},
		{
			label: localize("Rotate Sticker &By Angle..."),
			speech_recognition: ["rotate sticker by angle", "rotate sticker by an angle", "rotate the sticker by degrees", "set sticker angle", "sticker angle"],
			enabled: () => !!get_selected_sticker(),
			action: () => { show_rotate_sticker_dialog(); },
			description: localize("Rotates the selected sticker by any angle."),
		},
		{
			label: localize("&Make Sticker from Selection"),
			speech_recognition: ["make sticker", "make sticker from selection", "turn selection into sticker", "selection to sticker", "convert selection to sticker", "make this a sticker"],
			enabled: () => !!selection,
			action: () => { make_sticker_from_selection(); },
			description: localize("Turns the selection into a sticker layer, so it can be rotated, linked, and kept as a real image on the page."),
		},
		{
			label: localize("Flatten Stic&kers"),
			speech_recognition: ["flatten stickers", "flatten the stickers", "merge stickers", "merge stickers into the image", "rasterize stickers"],
			enabled: () => get_stickers().length > 0,
			action: () => { flatten_stickers(); },
			description: localize("Draws the stickers (animated GIFs) into the picture as pixels and removes them."),
		},
		{
			label: localize("Flatten Text La&yers"),
			speech_recognition: ["flatten text", "flatten text layers", "flatten the text", "rasterize text", "rasterize the text"],
			enabled: () => get_text_layers().length > 0,
			action: () => { flatten_text_layers(); },
			description: localize("Draws the web text layers into the picture as pixels and removes them."),
		},
		MENU_DIVIDER,
		{
			label: `${localize("&Attributes")}...`,
			...shortcut("Ctrl+E"),
			speech_recognition: [
				"attributes", "image attributes", "picture attributes", "image options", "picture options",
				"dimensions", "image dimensions", "picture dimensions",
				"resize canvas", "resize document", "resize page", // not resize image/picture because that implies scaling, handled by Stretch/Skew
				"set image size", "set picture size", "set canvas size", "set document size", "set page size",
				"image size", "picture size", "canvas size", "document size", "page size",
				"configure image size", "configure picture size", "configure canvas size", "configure document size", "configure page size",
			],
			action: () => { image_attributes(); },
			description: localize("Changes the attributes of the picture."),
		},
		{
			label: localize("&Clear Image"),
			...shortcut((window.is_electron_app || !looksLikeChrome) ? "Ctrl+Shift+N" : ""), // Ctrl+Shift+N opens incognito window in chrome
			speech_recognition: [
				"clear image", "clear canvas", "clear picture", "clear page", "clear drawing",
				// @TODO: erase?
			],
			// (mspaint says "Ctrl+Shft+N")
			action: () => { if (!selection) { clear(); } },
			enabled: () => !selection,
			description: localize("Clears the picture."),
			// action: ()=> {
			// 	if (selection) {
			// 		delete_selection();
			// 	} else {
			// 		clear();
			// 	}
			// },
			// mspaint says localize("Clears the picture or selection."), but grays out the option when there's a selection
		},
		{
			label: localize("&Draw Opaque"),
			speech_recognition: [
				"toggle draw opaque",
				"toggle transparent selection", "toggle transparent selections",
				"toggle transparent selection mode", "toggle transparent selections mode",
				"toggle opaque selection", "toggle opaque selections",
				"toggle opaque selection mode", "toggle opaque selections mode",
				// toggle opaque? toggle opacity?
				// @TODO: hide/show / "draw opaque" / "draw transparent"/translucent?
			],
			checkbox: {
				toggle: () => {
					tool_transparent_mode = !tool_transparent_mode;
					$G.trigger("option-changed");
				},
				check: () => !tool_transparent_mode,
			},
			description: localize("Makes the current selection either opaque or transparent."),
		},
	],
	// Adjustments and filters (adjustments.js), with some parody ones at the end
	["A&djustments"]: [
		{
			label: "&Brightness/Contrast...",
			speech_recognition: ["brightness", "contrast", "brightness contrast", "brighten", "darken", "make it brighter", "make it darker"],
			action: () => { show_brightness_contrast(); },
			description: "Adjusts the brightness and contrast of the picture or selection.",
		},
		{
			label: "&Hue/Saturation...",
			speech_recognition: ["hue", "saturation", "hue saturation", "shift hue", "change hue", "saturate", "desaturate", "lightness"],
			action: () => { show_hue_saturation(); },
			description: "Adjusts the hue, saturation, and lightness of the picture or selection.",
		},
		{
			label: "Opa&city...",
			speech_recognition: ["opacity", "transparency", "make it transparent", "make it see-through", "see through", "fade", "fade out", "translucent"],
			action: () => { show_opacity(); },
			description: "Makes the picture or selection partly see-through.",
		},
		{
			label: "&Posterize...",
			speech_recognition: ["posterize", "reduce colors", "fewer colors"],
			action: () => { show_posterize(); },
			description: "Reduces the number of color levels in the picture or selection.",
		},
		{
			label: "&Threshold...",
			speech_recognition: ["threshold", "black and white", "make black and white"],
			action: () => { show_threshold(); },
			description: "Turns the picture or selection into black and white at a chosen level.",
		},
		MENU_DIVIDER,
		{
			label: "&Auto Contrast",
			speech_recognition: ["auto contrast", "automatic contrast", "auto levels", "fix contrast"],
			action: () => { apply_auto_contrast(); },
			description: "Stretches the colors of the picture or selection to use the full range.",
		},
		{
			label: "&Grayscale",
			speech_recognition: ["grayscale", "greyscale", "gray scale", "grey scale", "remove color", "remove colors"],
			action: () => { apply_grayscale(); },
			description: "Removes the color from the picture or selection.",
		},
		{
			label: "S&epia",
			speech_recognition: ["sepia", "sepia tone", "old photo", "old fashioned"],
			action: () => { apply_sepia(); },
			description: "Gives the picture or selection an old-photo brown tint.",
		},
		MENU_DIVIDER,
		{
			label: "B&lur...",
			speech_recognition: ["blur", "gaussian blur", "soften", "make it blurry"],
			action: () => { show_blur(); },
			description: "Blurs the picture or selection.",
		},
		{
			label: "&Sharpen...",
			speech_recognition: ["sharpen", "unsharp mask", "make it sharper"],
			action: () => { show_sharpen(); },
			description: "Sharpens the picture or selection.",
		},
		{
			label: "Add &Noise...",
			speech_recognition: ["add noise", "noise", "grain", "add grain", "film grain"],
			action: () => { show_add_noise(); },
			description: "Adds random noise to the picture or selection.",
		},
		{
			label: "E&mboss",
			speech_recognition: ["emboss", "relief"],
			action: () => { apply_emboss(); },
			description: "Makes the picture or selection look raised, like an embossed surface.",
		},
		{
			label: "&Find Edges",
			speech_recognition: ["find edges", "edge detect", "edge detection", "outline", "edges"],
			action: () => { apply_find_edges(); },
			description: "Turns the picture or selection into outlines of its edges.",
		},
		MENU_DIVIDER,
		{
			label: "Make It P&op...",
			speech_recognition: ["make it pop", "pop", "more pop", "make it pop more"],
			action: () => { show_make_it_pop(); },
			description: "Makes the picture or selection pop. Results may vary.",
		},
		{
			label: "Att&itude...",
			speech_recognition: ["attitude", "adjust attitude", "adjust my attitude", "attitude adjustment", "cheer me up"],
			action: () => { show_attitude_coach(); },
			description: "Adjusts your attitude, with coaching from the Paint Assistant.",
		},
		{
			label: "&Deep Fry",
			speech_recognition: ["deep fry", "deep fried", "fry it"],
			action: () => { apply_deep_fry(); },
			description: "Deep fries the picture or selection, at 375 degrees.",
		},
		{
			label: "&1998 Film Filter",
			speech_recognition: ["1998 film filter", "film filter", "disposable camera", "date stamp", "vintage", "retro filter"],
			action: () => { apply_film_1998(); },
			description: "Makes the picture look like it came back from the one-hour photo lab in 1998.",
		},
		{
			label: "Add Lens Fla&re",
			speech_recognition: ["add lens flare", "lens flare", "flare", "make it cinematic"],
			action: () => { apply_lens_flare(); },
			description: "Adds a lens flare, as was the law in the late '90s.",
		},
		{
			label: "Fi&x Everything",
			speech_recognition: ["fix everything", "fix it", "fix my picture", "make it good", "magic fix"],
			action: () => { fix_everything(); },
			description: "Fixes everything wrong with the picture or selection.",
		},
	],
	[localize("&Page")]: [
		{
			label: localize("Page &Properties..."),
			speech_recognition: ["page properties", "page settings", "page background", "background color of the page", "wallpaper", "set wallpaper", "page color"],
			action: () => { show_page_properties_dialog(); },
			description: localize("Sets the page's background color, text color, and tiled wallpaper."),
		},
		{
			label: localize("Page &Width"),
			submenu: [
				{
					label: localize("&Phone (%1 px wide)", String(PHONE_WIDTH)),
					speech_recognition: ["phone width", "phone page", "make the page phone width", "narrow page"],
					enabled: () => main_canvas.width !== PHONE_WIDTH,
					action: () => { set_page_width("phone"); },
					description: localize("Makes the page as wide as a phone screen."),
				},
				{
					label: localize("&Classic (%1 px wide)", String(PAGE_WIDTH)),
					speech_recognition: ["classic width", "desktop width", "wide page", "make the page 800 wide"],
					enabled: () => main_canvas.width !== PAGE_WIDTH,
					action: () => { set_page_width("classic"); },
					description: localize("Makes the page the classic %1 px wide.", String(PAGE_WIDTH)),
				},
				{
					label: localize("Fit This &Screen"),
					speech_recognition: ["fit the screen", "fit this screen", "screen width", "make the page fit the screen"],
					enabled: () => main_canvas.width !== fit_page_width(),
					action: () => { set_page_width("screen"); },
					description: localize("Makes the page exactly as wide as this window shows."),
				},
			],
			description: localize("Sets how wide the page is (new pages start as wide as the screen they're made on)."),
		},
		{
			label: localize("Make Page Lon&ger"),
			speech_recognition: ["make the page longer", "make page longer", "longer page", "extend the page", "add space at the bottom", "more room"],
			action: () => { make_page_longer(); },
			description: localize("Adds 300 px to the bottom of the page (also the button under the picture)."),
		},
		{
			label: localize("Make Page Sh&orter"),
			speech_recognition: ["make the page shorter", "make page shorter", "shorter page", "trim the page"],
			enabled: () => main_canvas.height > 100,
			action: () => { make_page_shorter(); },
			description: localize("Removes 300 px from the bottom of the page."),
		},
		{
			label: localize("&Insert"),
			submenu: [
				...BLOCK_KINDS.filter((kind) => !kind.hidden).map((kind) => ({
					label: kind.label,
					speech_recognition: [`insert ${kind.label.toLowerCase()}`, `add ${kind.label.toLowerCase()}`],
					action: () => { add_block(kind.id, { x: 40, y: 40 }); },
					description: kind.description,
				})),
				{
					label: localize("Raw HTML"),
					speech_recognition: ["insert html", "insert raw html", "add html"],
					action: () => { show_block_html_dialog(add_block("raw", { x: 40, y: 40 })); },
					description: localize("Places a box of raw HTML on the page and opens it for editing."),
				},
				MENU_DIVIDER,
				{
					label: localize("Animated &GIF..."),
					speech_recognition: ["insert gif", "insert animated gif", "add animated gif"],
					action: () => { toggle_gif_picker(); },
					description: localize("Finds animated GIFs (GifCities) to put on the page."),
				},
				{
					label: localize("Image from &File..."),
					speech_recognition: ["insert image", "insert image from file", "add image from file"],
					action: () => { get_tool_by_id("TOOL_IMAGE_UPLOAD").action(); },
					description: localize("Puts an image file on the page as an element you can move and link."),
				},
			],
			description: localize("Adds an element to the page."),
		},
		MENU_DIVIDER,
		{
			label: localize("Edit Element &Text"),
			...shortcut("Enter"),
			speech_recognition: ["edit text", "edit element text", "edit the text", "type in the element"],
			enabled: () => !!get_selected_block()?.kind.editable,
			action: () => { edit_selected_block(); },
			description: localize("Edits the selected element's text in place."),
		},
		{
			label: localize("Element P&roperties..."),
			speech_recognition: ["element properties", "properties", "element settings", "block properties", "marquee settings", "counter settings"],
			enabled: () => !!get_selected_block(),
			action: () => { show_block_properties_dialog(); },
			description: localize("Changes the selected element's settings (speed, colors, level…)."),
		},
		{
			label: localize("Edit Element &HTML..."),
			speech_recognition: ["edit html", "edit element html", "view source", "edit the html", "edit source"],
			enabled: () => !!get_selected_block(),
			action: () => { show_block_html_dialog(); },
			description: localize("Edits the selected element's HTML directly."),
		},
		{
			label: localize("Add &Link to Element..."),
			speech_recognition: ["link element", "make element a link"],
			enabled: () => has_linkable_element(),
			action: () => { show_element_link_dialog(); },
			description: localize("Makes the selected element a link, or removes its link."),
		},
		{
			label: localize("Insert Lin&k..."),
			...shortcut("Ctrl+K"),
			speech_recognition: ["insert link", "add link", "link the text", "make a link", "hyperlink"],
			enabled: () => is_editing_block(),
			action: () => { show_text_link_dialog(); },
			description: localize("Links the selected words to a page of your site, a section, or an address."),
		},
		{
			label: localize("Copy Link to &Section"),
			speech_recognition: ["copy link to section", "copy section link", "link to this section", "section link"],
			enabled: () => !!get_selected_block()?.flow,
			action: () => { copy_section_link(); },
			description: localize("Copies the address of the selected section (the page plus #its-name)."),
		},
		MENU_DIVIDER,
		{
			label: localize("&Bring Element Forward"),
			speech_recognition: ["bring forward", "bring element forward", "raise element", "move element up"],
			enabled: () => !!get_selected_block(),
			action: () => { reorder_block(get_selected_block(), 1); },
			description: localize("Moves the selected element up in the stacking order."),
		},
		{
			label: localize("Send Element Bac&kward"),
			speech_recognition: ["send backward", "send element backward", "lower element", "move element down"],
			enabled: () => !!get_selected_block(),
			action: () => { reorder_block(get_selected_block(), -1); },
			description: localize("Moves the selected element down in the stacking order."),
		},
		{
			label: localize("&Flatten Element"),
			speech_recognition: ["flatten element", "flatten the element", "rasterize element", "merge element into the picture"],
			enabled: () => !!get_selected_block(),
			action: () => { flatten_block(get_selected_block()); },
			description: localize("Draws the selected element into the picture as pixels and removes it."),
		},
		{
			label: localize("Flatten &All Elements"),
			speech_recognition: ["flatten all elements", "flatten elements", "rasterize all elements"],
			enabled: () => get_blocks().length > 0,
			action: () => { flatten_blocks(); },
			description: localize("Draws every page element into the picture as pixels and removes them."),
		},
		{
			label: localize("&Delete Element"),
			speech_recognition: ["delete element", "remove element", "delete the element", "remove the element"],
			enabled: () => !!get_selected_block(),
			action: () => { delete_selected_block(); },
			description: localize("Removes the selected element from the page."),
		},
		MENU_DIVIDER,
		{
			label: "Do&ctor",
			speech_recognition: ["doctor", "page doctor", "page a doctor", "call a doctor", "is there a doctor in the house"],
			action: () => { page_doctor(); },
			description: "Pages a doctor to the OR.",
		},
	],
	// Everything about the site in one place (Jack, 2026-09-23: "multiple places the user could discover 'publish'")
	[localize("My &Site")]: [
		{
			label: localize("&Publish..."),
			speech_recognition: ["publish", "publish page", "publish this page", "put this on the web"],
			action: () => { publish_current_page("menu"); },
			description: localize("Puts this page on the web. Signs you in and names your site on the way, if need be."),
		},
		{
			label: localize("Open &Live Page"),
			speech_recognition: ["open live page", "open the live page", "view live page", "see the page on the web", "open my page on the web"],
			enabled: () => is_signed_in() && !!current_site_page(),
			action: () => { open_live_page(); },
			description: localize("Opens this page as the web shows it, in a new tab."),
		},
		{
			label: localize("Sha&re Page..."),
			speech_recognition: ["share", "share page", "share this page", "share link", "qr code", "invite someone", "invite a friend", "let someone join"],
			action: () => { show_share_dialog(); },
			description: localize("Shows a link and QR code anyone can use to draw on this page with you, right away."),
		},
		MENU_DIVIDER,
		{
			label: localize("My &Pages..."),
			speech_recognition: ["my pages", "show my pages", "all pages", "open a page", "open another page"],
			enabled: () => is_signed_in(),
			action: () => { show_my_site_dialog({ tab: "pages" }); },
			description: localize("Your site's pages, as tiles: open one, make one, see its versions."),
		},
		{
			label: localize("&New Page..."),
			speech_recognition: ["new page", "make a new page", "add a page", "another page"],
			enabled: () => is_signed_in(),
			action: () => { show_new_page_prompt(); },
			description: localize("Starts another page of your site."),
		},
		{
			label: localize("My &Files..."),
			speech_recognition: ["my files", "site files", "upload a file", "manage files"],
			enabled: () => is_signed_in(),
			action: () => { show_my_site_dialog({ tab: "files" }); },
			description: localize("Every file on your site: upload, delete, view."),
		},
		{
			label: localize("Page &History..."),
			speech_recognition: ["page history", "show page history", "show everyone's changes"],
			enabled: () => is_signed_in() && !!current_site_page(),
			action: () => { show_page_history(); },
			description: localize("Every change to this page by everyone editing it; go back to any version."),
		},
		MENU_DIVIDER,
		{
			label: localize("Site &Stats..."),
			speech_recognition: ["site stats", "who's viewing", "visitors", "how many people are looking", "site view"],
			action: () => { show_site_view(); },
			description: localize("Who's viewing and editing your site right now, its address, and your sites."),
		},
		MENU_DIVIDER,
		{
			label: localize("Sign &In..."),
			speech_recognition: ["sign in", "log in", "sign in with google"],
			enabled: () => !is_signed_in(),
			action: () => { show_sign_in_dialog(); },
			description: localize("Signs in with Google, or with a site's name and password."),
		},
		{
			label: localize("New Si&te..."),
			speech_recognition: ["new site", "make a new site", "another site", "create a site"],
			enabled: () => has_account(),
			action: async () => {
				const name = await show_new_site_dialog();
				if (name) { await switch_site(name); }
			},
			description: localize("Another site for your account, at its own …/~name/ address."),
		},
		{
			label: localize("Sign &Out"),
			speech_recognition: ["sign out", "log out"],
			enabled: () => is_signed_in() || has_account(),
			action: () => { sign_out(); $G.triggerHandler("site-settings-changed"); },
			description: localize("Signs out of your site on this computer. Your drawing stays."),
		},
	],
	[localize("&Colors")]: [
		{
			label: `${localize("&Edit Colors")}...`,
			speech_recognition: [
				"edit colors", "edit color", "edit custom colors", "edit custom color",
				"pick custom color", "choose custom color", "pick a custom color", "choose a custom color",
				"edit last color", "create new color", "choose new color", "create a new color", "pick a new color",
			],
			action: () => {
				show_edit_colors_window();
			},
			description: localize("Creates a new color."),
		},
		{
			label: "&Blue Screen Brush",
			speech_recognition: [
				"blue screen brush", "blue screen", "blue screen of death", "BSOD brush", "fatal exception brush", "crash brush",
			],
			checkbox: {
				toggle: () => { toggle_blue_screen_brush(); },
				check: () => is_blue_screen_brush_active(),
			},
			description: "Paints with a fatal exception. May crash occasionally.",
		},
		{
			label: "Of the &Wind",
			speech_recognition: ["of the wind", "colors of the wind", "paint with all the colors of the wind", "wind colors"],
			action: () => { colors_of_the_wind(); },
			description: "Paints with all the colors of the wind (Paint+ Max only).",
		},
		{
			label: localize("&Get Colors"),
			speech_recognition: [
				"get colors", "load colors", "load color palette", "load palette", "load color palette file", "load palette file", "load list of colors",
			],
			action: async () => {
				const { file } = await systemHooks.showOpenFileDialog({ formats: palette_formats });
				try {
					await load_anypalette();
				} catch (error) {
					show_file_format_errors({ as_palette_error: error });
					return;
				}
				AnyPalette.loadPalette(file, (error, new_palette) => {
					if (error) {
						show_file_format_errors({ as_palette_error: error });
					} else {
						palette = new_palette.map((color) => color.toString());
						$colorbox.rebuild_palette();
						window.console?.log(`Loaded palette: ${palette.map(() => "%c█").join("")}`, ...palette.map((color) => `color: ${color};`));
					}
				});
			},
			description: localize("Uses a previously saved palette of colors."),
		},
		{
			label: localize("&Save Colors"),
			speech_recognition: [
				"save colors", "save list of colors", "save color palette", "save palette", "save color palette file", "save palette file",
			],
			action: () => {
				load_anypalette(); // (starts loading the palette library while the dialog is up)
				const colors = palette.map((color) => get_rgba_from_color(color));
				systemHooks.showSaveFileDialog({
					dialogTitle: localize("Save Colors"),
					defaultFileName: localize("untitled.pal"),
					formats: palette_formats,
					getBlob: async (format_id) => {
						await load_anypalette();
						const ap = new AnyPalette.Palette();
						ap.name = "JS Paint Saved Colors";
						ap.numberOfColumns = 16; // 14?
						for (const [r, g, b] of colors) {
							ap.push(new AnyPalette.Color({
								red: r / 255,
								green: g / 255,
								blue: b / 255,
							}));
						}
						const file_content = AnyPalette.writePalette(ap, AnyPalette.formats[format_id]);
						const blob = new Blob([file_content], { type: "text/plain" });
						return new Promise((resolve) => {
							sanity_check_blob(blob, () => {
								resolve(blob);
							});
						});
					},
				});
			},
			description: localize("Saves the current palette of colors to a file."),
		},
	],
	// Parody: there's no AI, just a painting hidden under the canvas (ai-mode.js)
	["&AI"]: [
		{
			label: "&AI Mode",
			speech_recognition: [
				"AI mode", "toggle AI mode", "AI painting", "AI art", "artificial intelligence", "auto paint", "paint for me",
			],
			checkbox: {
				toggle: () => {
					toggle_ai_mode();
				},
				check: () => is_ai_mode_active(),
			},
			description: "Lets our neural brush turn your strokes into a masterpiece.",
		},
		{
			label: "&New AI Masterpiece",
			speech_recognition: [
				"new AI masterpiece", "new AI painting", "generate new painting", "regenerate", "generate masterpiece",
			],
			action: () => {
				start_ai_mode({ different: true });
			},
			description: "Starts a new painting for the AI to create.",
		},
		{
			label: "&Prompt...",
			speech_recognition: [
				"prompt", "AI prompt", "show prompt", "prompt box", "generate image", "generate an image", "text to image", "AI generate",
			],
			action: () => {
				show_prompt_box();
			},
			description: "Describe an image, and the AI will generate it.",
		},
		MENU_DIVIDER,
		{
			label: "&Enhance!",
			speech_recognition: [
				"enhance", "AI enhance", "AI upscale", "upscale", "zoom and enhance", "zoom enhance", "add detail", "make it sharper",
			],
			action: () => {
				show_enhance_dialog();
			},
			description: "Uses AI to add more detail to the picture or selection.",
		},
		{
			label: "&Content-Aware Fill",
			speech_recognition: [
				"content aware fill", "content-aware fill", "remove object", "remove this", "erase object", "fill selection", "magic eraser",
			],
			action: () => {
				content_aware_fill();
			},
			description: "Removes the selected part of the picture, and fills it in intelligently.",
		},
		MENU_DIVIDER,
		{
			label: "&Show Assistant",
			speech_recognition: [
				"assistant", "show assistant", "hide assistant", "toggle assistant", "paperclip", "help me", "office assistant",
			],
			checkbox: {
				toggle: () => {
					toggle_assistant();
				},
				check: () => is_assistant_visible(),
			},
			description: "Shows or hides your helpful Paint Assistant.",
		},
	],
	[localize("&Help")]: [
		{
			label: localize("&Help Topics"),
			speech_recognition: [
				"help topics", "help me", "show help", "help", "show help window", "show help topics", "open help",
				"help viewer", "show help viewer", "open help viewer",
			],
			action: () => { show_help(); },
			description: localize("Displays Help for the current task or command."),
		},
		{
			label: "&Send",
			speech_recognition: ["send help", "send", "help me please", "i need help", "s o s", "mayday"],
			action: () => { send_help(); },
			description: "Sends help.",
		},
		MENU_DIVIDER,
		{
			label: "Upgrade to &Paint+...",
			speech_recognition: [
				"upgrade", "upgrade to paint plus", "paint plus", "subscribe", "subscription", "manage subscription", "go premium", "buy paint plus",
			],
			action: () => { show_paint_plus(); },
			description: "Unlocks premium features, such as a badge.",
		},
		{
			label: "&Terms of Service",
			speech_recognition: [
				"terms of service", "terms", "terms and conditions", "legal", "show terms of service", "read the terms",
			],
			action: () => { show_terms_of_service(); },
			description: "Shows the Terms of Service you already agreed to.",
		},
		MENU_DIVIDER,
		{
			label: localize("&About Paint"),
			speech_recognition: [
				"about paint", "about js paint", "about jspaint", "show about window", "open about window", "about window",
				"app info", "about the app", "app information", "information about the app",
				"application info", "about the application", "application information", "information about the application",
				"who made this", "who did this", "who did this xd",
			],
			action: () => { show_about_paint(); },
			description: localize("Displays information about this application."),
			//description: localize("Displays program information, version number, and copyright."),
		},
	],
	[localize("E&xtras")]: [
		{
			emoji_icon: "⌚",
			label: localize("&History"),
			...shortcut("Ctrl+Shift+Y"),
			speech_recognition: [
				// This is a duplicate menu item (for easy access), so it doesn't need speech recognition data here.
			],
			action: () => { show_document_history(); },
			description: localize("Shows the document history and lets you navigate to states not accessible with Undo or Repeat."),
		},
		{
			emoji_icon: "🎞️",
			label: localize("&Render History As GIF"),
			...shortcut("Ctrl+Shift+G"),
			speech_recognition: [
				// @TODO: animated gif, blah
				"render history as gif", "render history as a gif", "render history animation", "make history animation", "make animation of history", "make animation of document history", "make animation from document history",
				"render a gif from the history", "render a gif animation from the history", "render an animation from the history",
				"make a gif from the history", "make a gif animation from the history", "make an animation from the history",
				"create a gif from the history", "create a gif animation from the history", "create an animation from the history",
				// aaaaaaaaaaaaaaaaaaaaaaaaaa *exponentially explodes*
				"make a gif", "make a gif of the history", "make a gif of the document history", "make a gif from the document history",
				"create a gif", "create a gif of the history", "create a gif of the document history", "create a gif from the document history",
				"make gif", "make gif of the history", "make gif of the document history", "make gif from the document history",
				"create gif", "create gif of the history", "create gif of the document history", "create gif from the document history",
				"make an animation", "make an animation of the history", "make an animation of the document history", "make an animation from the document history",
				"create an animation", "create an animation of the history", "create an animation of the document history", "create an animation from the document history",
				"make animation", "make animation of the history", "make animation of the document history", "make animation from the document history",
				"create animation", "create animation of the history", "create animation of the document history", "create animation from the document history",
			],
			action: () => { render_history_as_gif(); },
			description: localize("Creates an animation from the document history."),
		},
		// {
		// 	label: localize("Render History as &APNG",
		// 	// shortcut: "Ctrl+Shift+A",
		// 	action: ()=> { render_history_as_apng(); },
		// 	description: localize("Creates an animation from the document history."),
		// },
		MENU_DIVIDER,
		// {
		// 	label: localize("Extra T&ool Box",
		// 	checkbox: {
		// 		toggle: ()=> {
		// 			// this doesn't really work well at all to have two toolboxes
		// 			// (this was not the original plan either)
		// 			$toolbox2.toggle();
		// 		},
		// 		check: ()=> {
		// 			return $toolbox2.is(":visible");
		// 		},
		// 	},
		// 	description: localize("Shows or hides an extra tool box."),
		// },
		// {
		// 	label: localize("&Preferences",
		// 	action: ()=> {
		// 		// :)
		// 	},
		// 	description: localize("Configures JS Paint."),
		// }
		{
			emoji_icon: "🤪",
			label: localize("&Draw Randomly"),
			speech_recognition: [
				"draw randomly", "draw pseudorandomly", "draw wildly", "make random art",
			],
			checkbox: {
				toggle: () => {
					if (simulatingGestures) {
						stopSimulatingGestures();
					} else {
						simulateRandomGesturesPeriodically();
					}
				},
				check: () => {
					return simulatingGestures;
				},
			},
			description: localize("Draws randomly with different tools."),
		},
		MENU_DIVIDER,
		{
			emoji_icon: "👥",
			label: localize("&Multi-User"),
			submenu: [
				{
					label: localize("&New Session From Document"),
					speech_recognition: [
						"new session from document", "session from document", "online session",
						"enable multi-user", "enable multiplayer", "start multi-user", "start multiplayer",
						"start collaboration", "start collaborating", "multi-user mode", "multiplayer mode",
						"collaboration mode", "collaborative mode", "online mode", "go online", "share canvas",
						"play with friends", "draw with friends", "draw together with friends", "draw together",
						"multiplayer", "multi-user", "collaborate", "collaboration",
					],
					action: () => { show_multi_user_setup_dialog(true); },
					enabled: can_start_multi_user,
					description: localize("Starts a new multi-user session from the current document."),
				},
				{
					label: localize("New &Blank Session"),
					speech_recognition: [
						"new blank session", "new empty session", "new blank multi-user session", "new empty multi-user session",
						"new blank multiplayer session", "new multi-user session", "new multiplayer session",
						"new collaboration session", "start multi-user session", "start multiplayer session",
					],
					action: () => { show_multi_user_setup_dialog(false); },
					enabled: can_start_multi_user,
					description: localize("Starts a new multi-user session from an empty document."),
				},
				{
					label: "&Join Session...",
					speech_recognition: [
						"join session", "join a session", "join multi-user session", "join multiplayer session",
						"join a friend", "join friends", "join collaboration",
					],
					action: () => { show_multi_user_setup_dialog("join"); },
					enabled: can_start_multi_user,
					description: "Joins someone's multi-user session by its name.",
				},
				{
					label: "&Leave Session",
					speech_recognition: [
						"leave session", "leave multi-user session", "leave multiplayer session", "go offline", "stop collaborating",
						"end session", "end multi-user session", "exit multi-user", "exit multiplayer",
					],
					action: () => { window.new_local_session(); },
					enabled: () => !is_discord_embed && Boolean(window.in_multi_user_session?.()),
					description: "Leaves the multi-user session, keeping a copy of the picture in this browser.",
				},
			],
		},
		{
			emoji_icon: "💄",
			label: localize("&Themes"),
			submenu: [
				{
					emoji_icon: "⬜",
					label: localize("&Classic Light"),
					speech_recognition: [
						"reset theme", "revert theme setting",
						"classic theme", "switch to classic theme", "use classic theme", "set theme to classic", "set theme classic", "switch to classic theme", "switch theme to classic", "switch theme classic",
						"retro theme", "switch to retro theme", "use retro theme", "set theme to retro", "set theme retro", "switch to retro theme", "switch theme to retro", "switch theme retro",
						"normal theme", "switch to normal theme", "use normal theme", "set theme to normal", "set theme normal", "switch to normal theme", "switch theme to normal", "switch theme normal",
						"default theme", "switch to default theme", "use default theme", "set theme to default", "set theme default", "switch to default theme", "switch theme to default", "switch theme default",
						"original theme", "switch to original theme", "use original theme", "set theme to original", "set theme original", "switch to original theme", "switch theme to original", "switch theme original",
						"basic theme", "switch to basic theme", "use basic theme", "set theme to basic", "set theme basic", "switch to basic theme", "switch theme to basic", "switch theme basic",
						"90s theme", "switch to 90s theme", "use 90s theme", "set theme to 90s", "set theme 90s", "switch to 90s theme", "switch theme to 90s", "switch theme 90s",
						"windows 98 theme", "switch to windows 98 theme", "use windows 98 theme", "set theme to windows 98", "set theme windows 98", "switch to windows 98 theme", "switch theme to windows 98", "switch theme windows 98",
						"windows 95 theme", "switch to windows 95 theme", "use windows 95 theme", "set theme to windows 95", "set theme windows 95", "switch to windows 95 theme", "switch theme to windows 95", "switch theme windows 95",
						"windows 2000 theme", "switch to windows 2000 theme", "use windows 2000 theme", "set theme to windows 2000", "set theme windows 2000", "switch to windows 2000 theme", "switch theme to windows 2000", "switch theme windows 2000",
						// in contrast to the Dark theme:
						// TODO: stick with Modern/Classic while changing to Dark/Light variant
						"light theme", "switch to light theme", "use light theme", "set theme to light", "set theme light", "switch to light theme", "switch theme to light", "switch theme light",
						"light mode", "switch to light mode", "use light mode", "set mode to light", "set mode light", "switch to light mode", "switch mode to light", "switch mode light",
						"bright theme", "switch to bright theme", "use bright theme", "set theme to bright", "set theme bright", "switch to bright theme", "switch theme to bright", "switch theme bright",
						"bright mode", "switch to bright mode", "use bright mode", "set mode to bright", "set mode bright", "switch to bright mode", "switch mode to bright", "switch mode bright",
						"day theme", "switch to day theme", "use day theme", "set theme to day", "set theme day", "switch to day theme", "switch theme to day", "switch theme day",
						"day mode", "switch to day mode", "use day mode", "set mode to day", "set mode day", "switch to day mode", "switch mode to day", "switch mode day",
						"go light", "go bright",
						// new naming scheme
						"classic light", "light classic",
					],
					action: () => {
						set_theme("classic.css");
					},
					enabled: () => get_theme() != "classic.css",
					description: localize("Makes JS Paint look like MS Paint from Windows 98."),
				},
				{
					emoji_icon: "⬛",
					label: localize("Classic &Dark"),
					speech_recognition: [
						"dark theme", "switch to dark theme", "use dark theme", "set theme to dark", "set theme dark", "switch to dark theme", "switch theme to dark", "switch theme dark",
						"dark mode", "switch to dark mode", "use dark mode", "set mode to dark", "set mode dark", "switch to dark mode", "switch mode to dark", "switch mode dark",
						"dim theme", "switch to dim theme", "use dim theme", "set theme to dim", "set theme dim", "switch to dim theme", "switch theme to dim", "switch theme dim",
						"dim mode", "switch to dim mode", "use dim mode", "set mode to dim", "set mode dim", "switch to dim mode", "switch mode to dim", "switch mode dim",
						"night theme", "switch to night theme", "use night theme", "set theme to night", "set theme night", "switch to night theme", "switch theme to night", "switch theme night",
						"night mode", "switch to night mode", "use night mode", "set mode to night", "set mode night", "switch to night mode", "switch mode to night", "switch mode night",
						"go dark", "go dim",
						// new naming scheme
						"classic dark", "dark classic",
					],
					action: () => {
						set_theme("dark.css");
					},
					enabled: () => get_theme() != "dark.css",
					description: localize("Makes JS Paint look like MS Paint from Windows 98, with a dark color scheme."),
				},
				{
					emoji_icon: "⚪",
					label: localize("&Modern Light"),
					speech_recognition: [
						"modern theme", "switch to modern theme", "use modern theme", "set theme to modern", "set theme modern", "switch to modern theme", "switch theme to modern", "switch theme modern",
						// new naming scheme
						"modern light", "light modern",
					],
					action: () => {
						set_theme("modern.css");
					},
					enabled: () => get_theme() != "modern.css",
					description: localize("Gives JS Paint a more modern look, with light colors."),
				},
				{
					emoji_icon: "⚫",
					label: localize("Mod&ern Dark"),
					speech_recognition: [
						"dark modern theme", "switch to dark modern theme", "use dark modern theme", "set theme to dark modern", "set theme dark modern", "switch to dark modern theme", "switch theme to dark modern", "switch theme dark modern",
						// new naming scheme
						"modern dark", "dark modern",
					],
					action: () => {
						set_theme("modern-dark.css");
					},
					enabled: () => get_theme() != "modern-dark.css",
					description: localize("Gives JS Paint a more modern look, with dark colors."),
				},
				{
					emoji_icon: "❄️",
					label: localize("&Winter"),
					speech_recognition: [
						"winter theme", "switch to winter theme", "use winter theme", "set theme to winter", "set theme winter", "switch to winter theme", "switch theme to winter", "switch theme winter",
						"holiday theme", "switch to holiday theme", "use holiday theme", "set theme to holiday", "set theme holiday", "switch to holiday theme", "switch theme to holiday", "switch theme holiday",
						"christmas theme", "switch to christmas theme", "use christmas theme", "set theme to christmas", "set theme christmas", "switch to christmas theme", "switch theme to christmas", "switch theme christmas",
						"hanukkah theme", "switch to hanukkah theme", "use hanukkah theme", "set theme to hanukkah", "set theme hanukkah", "switch to hanukkah theme", "switch theme to hanukkah", "switch theme hanukkah",
					],
					action: () => {
						set_theme("winter.css");
					},
					enabled: () => get_theme() != "winter.css",
					description: localize("Makes JS Paint look festive for the holidays."),
				},
				{
					emoji_icon: "🫧",
					label: localize("&Bubblegum"),
					speech_recognition: [
						"bubblegum theme", "switch to bubblegum theme", "use bubblegum theme", "set theme to bubblegum", "set theme bubblegum", "switch to bubblegum theme", "switch theme to bubblegum", "switch theme bubblegum",
						"pink theme", "switch to pink theme", "use pink theme", "set theme to pink", "set theme pink", "switch to pink theme", "switch theme to pink", "switch theme pink",
						"pearlescent theme", "pearlescent bubblegum", "pearlescent pink",
						"pearly theme", "pearly bubblegum", "pearly pink",
						"shiny theme", "shiny bubblegum", "shiny pink",
						"3D theme", "3D bubblegum", "3D pink",
						"bubbly theme",
						"corporate bubblegum",
						"business pink",
					],
					action: () => {
						set_theme("bubblegum.css");
					},
					enabled: () => get_theme() != "bubblegum.css",
					description: localize("Makes JS Paint look like pearlescent bubblegum."),
				},
				{
					emoji_icon: "⊞",
					label: localize("Windows &XP"),
					speech_recognition: [
						"windows xp theme", "switch to windows xp theme", "use windows xp theme", "set theme to windows xp", "set theme windows xp", "switch to windows xp theme", "switch theme to windows xp", "switch theme windows xp",
						"xp theme", "switch to xp theme", "use xp theme", "set theme to xp", "set theme xp", "switch to xp theme", "switch theme to xp", "switch theme xp",
						"windows xp", "xp",
					],
					action: () => {
						set_theme("windows-xp.css");
					},
					enabled: () => get_theme() != "windows-xp.css",
					description: localize("Makes JS Paint look like Windows XP."),
				},
				// {
				// 	emoji_icon: "🪐",
				// 	label: localize("&Retro Futurist"),
				// 	speech_recognition: [
				// 		"retrofuturist theme", "switch to retrofuturist theme", "use retrofuturist theme", "set theme to retrofuturist", "set theme retrofuturist", "switch to retrofuturist theme", "switch theme to retrofuturist", "switch theme retrofuturist",
				// 		"retro futurist theme", "switch to retro futurist theme", "use retro futurist theme", "set theme to retro futurist", "set theme retro futurist", "switch to retro futurist theme", "switch theme to retro futurist", "switch theme retro futurist",
				// 		"retrofuturistic theme", "switch to retrofuturistic theme", "use retrofuturistic theme", "set theme to retrofuturistic", "set theme retrofuturistic", "switch to retrofuturistic theme", "switch theme to retrofuturistic", "switch theme retrofuturistic",
				// 		"retro futuristic theme", "switch to retro futuristic theme", "use retro futuristic theme", "set theme to retro futuristic", "set theme retro futuristic", "switch to retro futuristic theme", "switch theme to retro futuristic", "switch theme retro futuristic",
				// 		// spell-checker: disable
				// 		"scifi theme", "switch to scifi theme", "use scifi theme", "set theme to scifi", "set theme scifi", "switch to scifi theme", "switch theme to scifi", "switch theme scifi",
				// 		// spell-checker: enable
				// 		"sci-fi theme", "switch to sci-fi theme", "use sci-fi theme", "set theme to sci-fi", "set theme sci-fi", "switch to sci-fi theme", "switch theme to sci-fi", "switch theme sci-fi",
				// 	],
				// 	action: () => {
				// 		set_theme("retrofuturist.css");
				// 	},
				// 	enabled: false,
				// 	// enabled: () => get_theme() != "retrofuturist.css",
				// 	description: localize("Makes JS Paint look like the future as imagined in the past."),
				// },
				// {
				// 	emoji_icon: "🧺",
				// 	label: localize("&Picnic"),
				// 	speech_recognition: [
				// 		"picnic theme", "switch to picnic theme", "use picnic theme", "set theme to picnic", "set theme picnic", "switch to picnic theme", "switch theme to picnic", "switch theme picnic",
				// 		"pic-nic theme", "switch to pic-nic theme", "use pic-nic theme", "set theme to pic-nic", "set theme pic-nic", "switch to pic-nic theme", "switch theme to pic-nic", "switch theme pic-nic",
				// 		"sandbox theme", "switch to sandbox theme", "use sandbox theme", "set theme to sandbox", "set theme sandbox", "switch to sandbox theme", "switch theme to sandbox", "switch theme sandbox",
				// 		"wooden theme", "switch to wooden theme", "use wooden theme", "set theme to wooden", "set theme wooden", "switch to wooden theme", "switch theme to wooden", "switch theme wooden",
				// 	],
				// 	action: () => {
				// 		set_theme("picnic.css");
				// 	},
				// 	enabled: false,
				// 	// enabled: () => get_theme() != "picnic.css",
				// 	description: localize("Makes JS Paint look like a picnic in the park."),
				// },
			],
		},
		{
			emoji_icon: "🌍",
			label: localize("&Language"),
			submenu: available_languages.map((available_language) => (
				{
					emoji_icon: get_language_emoji(available_language),
					label: get_language_endonym(available_language),
					action: () => {
						set_language(available_language);
					},
					enabled: () => get_language() != available_language,
					description: localize("Changes the language to %1.", get_iso_language_name(available_language)),
				}
			)),
		},
		{
			emoji_icon: "🧑",
			// label: localize("Head Tracking"),
			// label: localize("M&ove Cursor With Head"),
			label: localize("Head Tracker"), // adding (Experimental) makes it too long, "WIP" or "Beta" feels too techy
			speech_recognition: [
				"head tracking", "head tracker", "move cursor with head", "control cursor with head", "mouse with head", "mouse cursor with head",
				"face tracking", "face tracker", "move cursor with face", "control cursor with face", "mouse with face", "mouse cursor with face",
				"head mouse", "face mouse", "facial mouse",
				"head cursor", "face cursor", "facial cursor",
				"head pointer", "face pointer", "facial pointer",
				"head control", "face control", "facial control",
				"head movement", "face movement", "facial movement",
				"head motion", "face motion", "facial motion",
				"head gestures", "face gestures", "facial gestures",
				"tracky mouse", // name of the library
			],
			checkbox: {
				toggle: () => {
					if (/head-tracker/i.test(location.hash)) {
						change_url_param("head-tracker", false);
					} else {
						change_url_param("head-tracker", true);
					}
				},
				check: () => {
					return /head-tracker/i.test(location.hash);
				},
			},
			description: localize("Controls the cursor with head movements."),
		},
		// Later on I'll probably merge the Head Tracker and Dwell Clicker options into a Tracky Mouse option,
		// or I'll create a preferences screen, where I'll be able to better clarify the relationships between features.
		{
			emoji_icon: "⏱️",
			// label: localize("Dwell &Click"),
			label: localize("Dwell &Clicker"),
			speech_recognition: [
				"dwell clicking", "dwell click", "dwell clicker", "auto click", "auto clicker", "auto clicking", "click automatically",
				"stop clicking", "stop auto clicking", "stop auto click", "stop auto clicker", "stop dwell clicking", "stop dwell click", "stop dwell clicker",
			],
			checkbox: {
				toggle: () => {
					if (/head-tracker/i.test(location.hash)) {
						// @TODO: confirmation dialog that you could cancel with dwell clicking!
						// Or: make head tracker work independently of dwell clicking, i.e. with facial gestures
						// if (confirm("This will disable head tracker mode.")) {
						// change_some_url_params({
						// 	"head-tracker": false,
						// 	"dwell-clicker": false,
						// });
						// }
					} else if (/dwell-clicker/i.test(location.hash)) {
						change_url_param("dwell-clicker", false);
					} else {
						change_url_param("dwell-clicker", true);
					}
				},
				check: () => {
					return /dwell-clicker|head-tracker/i.test(location.hash);
				},
			},
			enabled: () => {
				return !/head-tracker/i.test(location.hash);
			},
			description: localize("Clicks automatically after hovering in one place."),
		},
		{
			emoji_icon: "🔍",
			// label: localize("&Enlarge Buttons"), // too specific; it also enlarges windows and other UI elements
			label: localize("&Enlarge UI"), // a bit technical, but hopefully common enough
			// label: localize("&Enlarge Interface"), // avoids an acronym, but not much less technical
			speech_recognition: [
				"enlarge buttons", "enlarge ui", "enlarge user interface", "enlarge interface", "enlarge the buttons", "enlarge the user interface", "enlarge the interface", "make buttons bigger", "make ui bigger", "make user interface bigger", "make interface bigger", "make the buttons bigger", "make the user interface bigger", "make the interface bigger", "bigger buttons", "bigger ui", "bigger user interface", "bigger interface",
				"toggle enlarged buttons", "toggle enlarged ui", "toggle enlarged user interface", "toggle enlarged interface", "toggle bigger buttons", "toggle bigger ui", "toggle bigger user interface", "toggle bigger interface",
				"enable enlarged buttons", "enable enlarged ui", "enable enlarged user interface", "enable enlarged interface", "enable bigger buttons", "enable bigger ui", "enable bigger user interface", "enable bigger interface",
				"disable enlarged buttons", "disable enlarged ui", "disable enlarged user interface", "disable enlarged interface", "disable bigger buttons", "disable bigger ui", "disable bigger user interface", "disable bigger interface",
				"shrink buttons", "shrink ui", "shrink user interface", "shrink interface", "shrink the buttons", "shrink the user interface", "shrink the interface", "make buttons smaller", "make ui smaller", "make user interface smaller", "make interface smaller", "make the buttons smaller", "make the user interface smaller", "make the interface smaller", "smaller buttons", "smaller ui", "smaller user interface", "smaller interface",
			],
			checkbox: {
				toggle: () => {
					change_url_param("enlarge-ui", !/enlarge-ui/i.test(location.hash));
				},
				check: () => {
					return /enlarge-ui/i.test(location.hash);
				},
			},
			description: localize("Enlarges buttons, windows, and menus for easier clicking."),
		},
		{
			emoji_icon: "↩️", // doesn't match orientation of the actual button icon's arrow
			// label: localize("&Floating Undo/Redo Buttons"),
			// label: localize("Easy Undo/Redo"),
			// label: localize("Easy &Undo"),
			// label: localize("Easy &Undo Button"),
			// label: localize("Floating &Undo"), // it might not always be floating, it might become part of the tool box
			label: localize("Quick Undo Button"), // a bit long
			// label: localize("Quick Undo"), // "Quick Undo" also refers to pressing both mouse buttons to cancel an action, not that you can't have multiple ways to "quick undo" if that's the better name
			speech_recognition: [
				"quick undo button", "toggle quick undo button", "floating undo button", "easy undo", "big undo button",
			],
			checkbox: {
				toggle: () => {
					change_url_param("easy-undo", !/easy-undo/i.test(location.hash));
				},
				check: () => {
					return /easy-undo/i.test(location.hash);
				},
			},
			description: localize("Adds a button for undoing the last action."),
		},
		{
			emoji_icon: "🎨",
			label: localize("&Color Box"),
			submenu: [
				{
					radioItems: [
						{
							label: localize("&Bottom"),
							value: "bottom",
							description: localize("Puts the color box at the bottom of the window."),
							speech_recognition: [
								"color box at the bottom", "colors at the bottom", "palette at the bottom", "move the palette to the bottom", "move the color box to the bottom",
								"horizontal color box", "horizontal palette", "toggle horizontal color box", "toggle horizontal palette",
							],
						},
						{
							label: localize("&Right"),
							value: "right",
							description: localize("Puts the color box on the right, arranged vertically."),
							speech_recognition: [
								"color box on the right", "colors on the right", "palette on the right", "move the palette to the right", "move the color box to the right",
								"vertical color box", "vertical palette", "toggle vertical color box", "toggle vertical color box mode", "toggle vertical palette",
							],
						},
						{
							label: localize("&Top"),
							value: "top",
							description: localize("Puts the color box at the top of the window."),
							speech_recognition: [
								"color box at the top", "colors at the top", "palette at the top", "move the palette to the top", "move the color box to the top",
							],
						},
					],
					ariaLabel: localize("Color Box Position"),
					getValue: () => (/vertical-color-box-mode/i.test(location.hash) ? "right" : /color-box-top/i.test(location.hash) ? "top" : "bottom"),
					setValue: (/** @type {string} */ value) => {
						change_some_url_params({ "vertical-color-box-mode": value === "right", "color-box-top": value === "top" });
					},
				},
			],
			description: localize("Chooses where the color box goes: the bottom, the right, or the top."),
		},
		{
			emoji_icon: "🎙️",
			label: localize("&Speech Recognition"),
			speech_recognition: [
				"toggle speech recognition", "toggle speech recognition mode",
				"disable speech recognition", "disable speech recognition mode", "turn off speech recognition", "turn off speech recognition mode", "leave speech recognition mode", "exit speech recognition mode",
			],
			checkbox: {
				toggle: () => {
					if (/speech-recognition-mode/i.test(location.hash)) {
						change_url_param("speech-recognition-mode", false);
					} else {
						change_url_param("speech-recognition-mode", true);
					}
				},
				check: () => {
					return speech_recognition_active;
				},
			},
			enabled: () => speech_recognition_available,
			description: localize("Controls the application with voice commands."),
		},
		MENU_DIVIDER,
		{
			emoji_icon: "🗃️",
			label: localize("Manage Storage"),
			speech_recognition: [
				// This is a duplicate menu item (for easy access), so it doesn't need speech recognition data here.
			],
			action: () => { manage_storage(); },
			description: localize("Manages storage of previously created or opened pictures."),
		},
		MENU_DIVIDER,
		{
			emoji_icon: "📢",
			label: localize("Project News"),
			speech_recognition: [
				"project news", "news about the project", "news about this project",
				"app news", "news about the app", "news about this app",
				"application news", "news about the application", "news about this application",
				"what's new", "new features",
				"show news", "show news update", "news update",
			],
			action: () => { show_news(); },
			description: localize("Shows news about JS Paint."),
		},
		{
			emoji_icon: "👾", // "👋",
			label: localize("Discord"),
			speech_recognition: [
				"chat on discord", "discord server", "discord community", "join the discord", "join discord", "visit the discord", "visit discord", "discord chat",
			],
			action: () => {
				window.open("https://discord.gg/jxQBK3k8tx");
			},
			description: localize("Joins the community on Discord."),
		},
		{
			emoji_icon: "ℹ️",
			label: localize("GitHub"),
			speech_recognition: [
				"repo on github", "project on github", "show the source code", "show source code",
			],
			action: () => { window.open("https://github.com/enderandrew/jspaint"); },
			description: localize("Shows the project on GitHub."),
		},
		{
			emoji_icon: "💵",
			label: localize("Donate"),
			speech_recognition: [
				"donate", "make a monetary contribution",
			],
			action: () => { window.open("https://www.paypal.me/IsaiahOdhner"); },
			description: localize("Supports the project."),
		},
	],
};

// Native rooms do not use Firebase session names.
if (native_multiplayer && !is_discord_embed) {
	const active = () => Boolean(window.paint93_room_active?.());
	const action = (name) => () => window.paint93_action?.(name);
	for (const menu of Object.values(menus)) {
		const index = menu.findIndex((item) => typeof item === "object" && "label" in item && item.label === localize("&Multi-User"));
		if (index === -1) { continue; }
		menu[index] = {
			emoji_icon: "👥",
			label: localize("&Multi-User"),
			submenu: [
				{ label: "&Host Paint Room...", action: action("host"), enabled: () => !active() && can_start_multi_user(), description: "Share the current bitmap using your own Paint93 server." },
				{ label: "New &Blank Room...", action: action("blank"), enabled: () => !active() && can_start_multi_user(), description: "Start a blank collaborative painting." },
				{ label: "&Join or Resume Room...", action: action("join"), enabled: () => !active() && can_start_multi_user(), description: "Join using an invitation or private resume code." },
				{ label: "Show &Invitation...", action: action("invite"), enabled: active, description: "Copy the shareable room link." },
				{ label: "Room &Status...", action: action("status"), enabled: active, description: "View connection state and participant count." },
				{ label: "&Resync from Server...", action: action("resync"), enabled: active, description: "Explicitly discard unsynchronized changes and reload the room." },
				{ label: "&Leave Room", action: action("leave"), enabled: active, description: "Disconnect and keep the local drawing." },
			],
		};
	}
} else if (!multi_user_available) {
	for (const menu of Object.values(menus)) {
		const index = menu.findIndex((item) => typeof item === "object" && "label" in item && item.label === localize("&Multi-User"));
		if (index === -1) { continue; }
		menu.splice(menu[index - 1] === MENU_DIVIDER ? index - 1 : index, menu[index - 1] === MENU_DIVIDER ? 2 : 1);
	}
}

for (const [top_level_menu_key, menu] of Object.entries(menus)) {
	const top_level_menu_name = top_level_menu_key.replace(/&/, "");
	const add_literal_navigation_speech_recognition = (menu, ancestor_names) => {
		for (const menu_item of menu) {
			if (menu_item && menu_item.radioItems) {
				add_literal_navigation_speech_recognition(menu_item.radioItems, ancestor_names); // (a group of choices has no label of its own)
			} else if (menu_item !== MENU_DIVIDER) {
				const menu_item_name = menu_item.label.replace(/&|\.\.\.|\(|\)/g, "");
				// console.log(menu_item_name);
				let menu_item_matchers = [menu_item_name];
				if (/\//.test(menu_item_name)) {
					menu_item_matchers = [
						menu_item_name,
						menu_item_name.replace(/\//, " "),
						menu_item_name.replace(/\//, " and "),
						menu_item_name.replace(/\//, " or "),
						menu_item_name.replace(/\//, " slash "),
					];
				}
				menu_item_matchers = menu_item_matchers.map((menu_item_matcher) => {
					return `${ancestor_names} ${menu_item_matcher}`;
				});
				menu_item.speech_recognition = (menu_item.speech_recognition || []).concat(menu_item_matchers);
				// console.log(menu_item_matchers, menu_item.speech_recognition);

				if (menu_item.submenu) {
					add_literal_navigation_speech_recognition(menu_item.submenu, `${ancestor_names} ${menu_item_name}`);
				}
			}
		}
	};
	add_literal_navigation_speech_recognition(menu, top_level_menu_name);
}

export { menus };

/**
 * Expands a shortcut label into an object with the label and a corresponding ARIA key shortcuts value.
 * Could handle "CtrlOrCmd" like Electron does, here, or just treat "Ctrl" as control or command.
 * Of course it would be more ergonomic if OS-GUI.js handled this sort of thing,
 * and I have thought about rewriting the OS-GUI API to mimic Electron's.
 * I also have some munging logic in electron-main.js related to this.
 * @param {string} shortcutLabel
 * @returns {{shortcutLabel?: string, ariaKeyShortcuts?: string}}
 */
function shortcut(shortcutLabel) {
	if (!shortcutLabel) return {};
	const ariaKeyShortcuts = shortcutLabel.replace(/Ctrl/g, "Control").replace(/\bDel\b/, "Delete");//.replace(/\bEsc\b/, "Escape").replace(/\bIns\b/, "Insert");
	if (!validateAriaKeyshortcuts(ariaKeyShortcuts)) {
		console.error(`Invalid ARIA key shortcuts: ${JSON.stringify(ariaKeyShortcuts)} (from shortcut label: ${JSON.stringify(shortcutLabel)}) (or validator is incomplete)`);
	}
	return {
		shortcutLabel,
		ariaKeyShortcuts,
	};
}

/**
 * Validates an aria-keyshortcuts value.
 *
 * AI-generated code (ChatGPT), prompted with the spec section: https://w3c.github.io/aria/#aria-keyshortcuts
 *
 * @param {string} value
 * @returns {boolean} valid
 */
function validateAriaKeyshortcuts(value) {
	// Define valid modifier and non-modifier keys based on UI Events KeyboardEvent key Values spec
	const modifiers = ["Alt", "Control", "Shift", "Meta", "AltGraph"];
	const nonModifiers = [
		"A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
		"N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
		"1", "2", "3", "4", "5", "6", "7", "8", "9", "0",
		"Delete",
		"Enter", "Tab", "ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown",
		"PageUp", "PageDown", "End", "Home", "Escape", "Space", "Plus",
		"Minus", "Comma", "Period", "Slash", "Backslash", "Quote", "Semicolon",
		"BracketLeft", "BracketRight", "F1", "F2", "F3", "F4", "F5", "F6",
		"F7", "F8", "F9", "F10", "F11", "F12",
		// Add more non-modifier keys as needed
	];

	// Split the value into individual shortcuts
	const shortcuts = value.split(" ");

	// Function to validate a single shortcut
	function validateShortcut(shortcut) {
		const keys = shortcut.split("+");

		if (keys.length === 0) {
			return false;
		}

		let nonModifierFound = false;

		// Check each key in the shortcut
		for (let i = 0; i < keys.length; i++) {
			const key = keys[i];

			if (modifiers.includes(key)) {
				if (nonModifierFound) {
					// Modifier key found after a non-modifier key
					return false;
				}
			} else if (nonModifiers.includes(key)) {
				if (nonModifierFound) {
					// Multiple non-modifier keys found
					return false;
				}
				nonModifierFound = true;
			} else {
				// Invalid key
				return false;
			}
		}

		// Ensure at least one non-modifier key is present
		return nonModifierFound;
	}

	// Validate all shortcuts
	for (let i = 0; i < shortcuts.length; i++) {
		if (!validateShortcut(shortcuts[i])) {
			return false;
		}
	}

	return true;
}

/** @type {[string, boolean][]} */
const ariaKeyShortcutsTestCases = [
	["Control+A Shift+Alt+B", true],
	["Control+Shift+1", true],
	["Shift+Alt+T Control+5", true],
	["T", true],
	["ArrowLeft", true],
	["Shift+T Alt+Control", false],
	["T+Shift", false],
	["Alt", false],
	["IncredibleKey", false],
	["Ctrl+Shift+A", false],
];
for (const [ariaKeyShortcuts, expectedValidity] of ariaKeyShortcutsTestCases) {
	const returnedValidity = validateAriaKeyshortcuts(ariaKeyShortcuts);
	if (returnedValidity !== expectedValidity) {
		console.error(`validateAriaKeyshortcuts("${ariaKeyShortcuts}") returned ${returnedValidity} but expected ${expectedValidity}`);
	}
}
