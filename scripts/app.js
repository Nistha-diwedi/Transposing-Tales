/* Cache-bust version: v2 */
var PROXY_BASE = (window.APP_CONFIG && window.APP_CONFIG.PROXY_BASE || '').replace(/\/$/, '');
var GEMINI_BASE = (window.APP_CONFIG && window.APP_CONFIG.GEMINI_BASE || '').replace(/\/$/, '');

// Local generation history stored in localStorage under this key
// Use `var` to avoid temporal-dead-zone issues if this file is loaded/executed
// in a way that calls functions before `const` initialization (some browsers
// or build tools may reorder). `var` is intentionally used here for robustness.
var GENERATION_HISTORY_KEY = 'generationHistory';

function loadGenerationHistory() {
  try {
    const raw = localStorage.getItem(GENERATION_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // Ensure we always return an array
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch (e) {
    console.error('Failed to load generation history from localStorage', e);
    return [];
  }
}

function saveGenerationHistory(arr) {
  try {
    if (!Array.isArray(arr)) arr = [];
    localStorage.setItem(GENERATION_HISTORY_KEY, JSON.stringify(arr));
  } catch (e) {
    console.error('Failed to save generation history to localStorage', e);
  }
}

function addGenerationHistoryEntry(query) {
  console.log('addGenerationHistoryEntry called with:', query);
  const arr = loadGenerationHistory();
  const entry = { id: Date.now(), timestamp: Date.now(), query };
  arr.push(entry);
  console.log('Saving entry to history:', entry);
  saveGenerationHistory(arr);
  // Re-render after saving
  renderGenerationHistory();
}

function deleteGenerationHistoryEntry(id) {
  let arr = loadGenerationHistory();
  arr = arr.filter(e => e.id !== id);
  saveGenerationHistory(arr);
  renderGenerationHistory();
}

function formatTimestamp(ts) {
  const d = new Date(ts);
  const day = d.getDate();
  const month = d.toLocaleString('en-US', { month: 'short' });
  const year = String(d.getFullYear()).slice(-2);
  const time = d.toLocaleString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${day} ${month} ${year}, ${time}`;
}

// Utility: run a function when DOM is ready
function onDOMReady(fn) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn);
  } else {
    fn();
  }
}

function renderGenerationHistory() {
  const container = document.querySelector('.searchhistory');
  if (!container) {
    console.warn('searchhistory container not found in DOM yet. History will render after DOM loads.');
    return;
  }

  // Clear and recreate header + separator
  container.innerHTML = '';
  const header = document.createElement('center');
  const h2 = document.createElement('h2');
  h2.innerText = 'Generations';
  header.appendChild(h2);
  container.appendChild(header);
  const sep = document.createElement('div');
  sep.className = 'separator';
  container.appendChild(sep);

  const arr = loadGenerationHistory();
  console.log('Loaded history from localStorage:', arr);
  arr.forEach(entry => {
    const row = document.createElement('div');
    row.className = 'gen-row';
    row.dataset.id = entry.id;

    const p = document.createElement('p');
    p.textContent = ` • ${formatTimestamp(entry.timestamp)} : ${entry.query}`;
    p.style.display = 'inline-block';
    p.style.marginRight = '8px';

    const delBtn = document.createElement('button');
    delBtn.textContent = 'Delete';
    delBtn.style.marginLeft = '6px';
    delBtn.addEventListener('click', function () {
      deleteGenerationHistoryEntry(entry.id);
    });

    row.appendChild(p);
    row.appendChild(delBtn);
    container.appendChild(row);
  });
}

// Try rendering immediately if the container is already present (script placed at end of body)
try {
  const immediateContainer = document.querySelector('.searchhistory');
  if (immediateContainer) {
    console.log('searchhistory found at script load — rendering immediately');
    renderGenerationHistory();
  } else {
    // Render generation history when DOM is ready
    onDOMReady(() => {
      console.log('DOM ready. Rendering generation history...');
      renderGenerationHistory();
    });
  }
} catch (e) {
  console.warn('Error while attempting immediate render of generation history', e);
}

// Also attempt to render after full window load as a fallback
window.addEventListener('load', function() {
  try {
    console.log('Window load event fired. Rendering generation history (fallback).');
    renderGenerationHistory();
  } catch (e) {
    console.warn('renderGenerationHistory failed during window.load fallback', e);
  }
});

// Called from <body onload="checklocals()"> if present in the HTML.
// Loads generation history from localStorage and renders it into the
// `.searchhistory` container. Returns the array of history entries.
function checklocals() {
  try {
    const arr = loadGenerationHistory();
    // Render (this will clear and rebuild the container)
    renderGenerationHistory();
    return arr;
  } catch (e) {
    console.error('checklocals failed:', e);
    return [];
  }
}

// Expose to window in case inline onload expects a global
window.checklocals = checklocals;


// Note: generation history is stored and rendered from localStorage using
// renderGenerationHistory(). Firebase-based history display was removed
// to keep generation history local as requested.


// Function to record user's search history in the Realtime Database (via proxy)
function recordSearchHistory(query) {
  const combinationofphoneandname = localStorage.getItem('combinationofphoneandname');

  if (combinationofphoneandname) {
    fetch(PROXY_BASE + '/db/users/' + encodeURIComponent(combinationofphoneandname) + '/searchHistory.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timestamp: { '.sv': 'timestamp' }, query: query })
    }).then(() => {
      console.log('Search history recorded successfully');
    }).catch(error => {
      console.error('Error recording search history:', error);
    });

  } else {
    console.error('Phone number not found in local storage');
  }
}


// --- Gemini helpers -----------------------------------------------------
// Pull displayable text out of a Gemini response. Tolerant of multi-part
// responses, "thought" parts (Gemini 2.5) and minor shape differences — the
// old code read only candidates[0].content.parts[0].text and threw (→ empty
// → "Could not generate lyrics") whenever the shape differed slightly.
function extractGeminiText(result) {
  try {
    const cands = result && result.candidates;
    if (!cands || !cands.length) return '';
    for (const cand of cands) {
      const parts = cand && cand.content && cand.content.parts;
      if (!parts) continue;
      let out = '';
      for (const p of parts) {
        if (p && typeof p.text === 'string' && !p.thought) out += p.text;
      }
      if (out.trim()) return out.trim();
    }
    return '';
  } catch (e) {
    return '';
  }
}

// Translate an empty/blocked response into a specific user-facing reason.
function geminiFailureMessage(status, result) {
  if (status === 429) {
    return 'The lyrics model is busy right now (rate limit). Please wait a few seconds and try again.';
  }
  if (status >= 500) {
    return 'The lyrics service is temporarily unavailable. Please try again in a moment.';
  }
  try {
    if (result && result.promptFeedback && result.promptFeedback.blockReason) {
      return 'This request was blocked by the content filter. Try a different book or rephrase it.';
    }
    const fr = result && result.candidates && result.candidates[0] && result.candidates[0].finishReason;
    if (fr === 'SAFETY' || fr === 'RECITATION' || fr === 'PROHIBITED_CONTENT' || fr === 'BLOCKLIST') {
      return 'This request was blocked by the content filter. Try a different book or rephrase it.';
    }
    if (fr === 'MAX_TOKENS') {
      return 'The response was cut off — please try again.';
    }
  } catch (e) { /* fall through */ }
  return 'Could not generate lyrics — please try again.';
}

// POST to the Gemini proxy with automatic retries on transient (429 / 5xx)
// failures, which are the most common cause of intermittent empty results.
async function callGemini(payload, attempts = 3) {
  let resp = null;
  for (let i = 0; i < attempts; i++) {
    resp = await fetch(GEMINI_BASE + '/api/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    // Success or a permanent client error — return immediately.
    if (resp.status !== 429 && resp.status < 500) return resp;
    // Transient — back off briefly, then retry (skip the wait after the last try).
    if (i < attempts - 1) {
      await new Promise(r => setTimeout(r, 700 * (i + 1)));
    }
  }
  return resp;
}

// Generation tuning: cap output length and disable "thinking" so the model
// spends its token budget on the lyrics, not on hidden reasoning (a known
// cause of empty MAX_TOKENS responses on Gemini 2.5).
var GENERATION_CONFIG = { temperature: 0.95, maxOutputTokens: 2048, thinkingConfig: { thinkingBudget: 0 } };

// --- UI loading helpers -------------------------------------------------
// Toggle the spinner on the generate button (and block re-clicks while busy).
function setComposerLoading(isLoading) {
  const sendBtn = document.querySelector('.send');
  if (sendBtn) {
    sendBtn.classList.toggle('is-loading', isLoading);
    sendBtn.disabled = isLoading;
  }
}

// Show an animated "composing" spinner inside the lyrics output box.
function showLyricsLoader() {
  const out = document.getElementById('responseOutput');
  if (out) {
    out.innerHTML = '<div class="output-loading"><div class="spinner"></div><p>Composing your lyrics…</p></div>';
  }
}

// Toggle the loading overlay on the soundtrack player.
function setPlayerSearching(isSearching) {
  const shell = document.querySelector('.player-shell');
  if (shell) shell.classList.toggle('is-searching', isSearching);
}

async function sendQuery() {
  // const systemPromptInput = document.getElementById("systemPromptInput");
  const queryInput = document.getElementById("queryInput");
  const responseOutput = document.getElementById("responseOutput");
  // note: `newstyle.html` has `.searchhistory` and `#responseOutput`, but
  // no `#genresresponseoutput` element; we'll display genre text inside
  // the `.searchhistory` box.
  const searchHistoryDiv = document.querySelector('.searchhistory');
  const ytIframe = document.getElementById("ytIframe");

  // const systemPrompt = "User Will Give You A Prompt Of Book Title along with language And You Have To Create a point wise summary of '500 words' strictly having '10 words' in a single point and Lyrics On Basis Of The Book's Genres in user inputted language. \n";

  const systemPrompt = `
    User Will Give You a Book Title along with Language And You Have to write a beautiful song lyrics on Basis of The Book's Genre and story in user language that user gave.\n
    
    ### TODO -
    - Each line should be breaked using "<br>" tag as you are wrting that in under html "div" container. so format everything properly by using HTML Tags Only so that user will get the properly formatted, well-structure output.
    - Use HTML Tags only to Format the your texts.
    - Don't forget to give Heading to the Lyrics. "<h2>"
    - You Must only output the "lyrics directly". No chat, No other things.

    ### DO-NOT -
    - Do not use Hard Language.
    - Never use markdown code blocks.
    - Do not say anything, like chatting from user.
    - Do not use Markdown in any condition.

    ---

    *Here is the User's Need* :

`

  const query = queryInput.value;

  const searchvalue = queryInput.value.trim();

  if (searchvalue !== '') {
    recordSearchHistory(searchvalue);
  } else {
    console.error('Empty query');
  }

  // Don't fire on an empty query — also avoids a confusing loading state.
  if (searchvalue === '') {
    return;
  }

  // Save and show the current search in local generation history
  if (searchHistoryDiv) {
    addGenerationHistoryEntry(searchvalue);
  }

  // Show loading feedback so the user knows generation is in progress
  // and doesn't keep re-clicking.
  setComposerLoading(true);
  showLyricsLoader();

  try {
    // 1) Generate the content (lyrics) first
    const genResp = await callGemini({
      contents: [
        {
          parts: [
            { text: systemPrompt },
            { text: query },
          ],
        },
      ],
      generationConfig: GENERATION_CONFIG,
    });

    let generationResult = null;
    try {
      generationResult = await genResp.json();
    } catch (e) {
      console.error('Failed to parse generation response JSON:', e);
    }

    let generatedText = extractGeminiText(generationResult);

    if (!generatedText) {
      console.error('Empty/blocked generation response:', genResp.status, generationResult);
      responseOutput.textContent = geminiFailureMessage(genResp.status, generationResult);
      return;
    }

    generatedText = generatedText.replace(/^\s*```(?:html)?\s*\n?/i, "").replace(/\n?\s*```\s*$/i, "");
    const formattedText = generatedText.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    responseOutput.innerHTML = formattedText;

    // 2) Now infer genre from the generated text (sequential)
    const genrePrompt = "Based on the text below, return the most accurate single-word genre or theme (one word only).\nText:\n" + generatedText;

    const genreResp = await callGemini({
      contents: [
        {
          parts: [
            { text: genrePrompt },
          ],
        },
      ],
      generationConfig: GENERATION_CONFIG,
    });

    let genreResult2 = null;
    try {
      genreResult2 = await genreResp.json();
    } catch (e) {
      console.error('Failed to parse genre response JSON:', e);
    }
    const genreText = extractGeminiText(genreResult2);

    if (genreText) {
      setPlayerSearching(true);
      searchYouTube(genreText);
    } else {
      console.warn('No genre produced by model; skipping YouTube search.');
    }

  } catch (error) {
    console.error(error);
    responseOutput.textContent = "Error: Could not communicate with : Hyper_X_Gemini Model.";
  } finally {
    // Always restore the generate button, success or failure.
    setComposerLoading(false);
  }
}


function searchYouTube(genre) {
  // Get iframe element (safe in case called from elsewhere)
  const ytIframeEl = document.getElementById('ytIframe');
  if (!ytIframeEl) {
    console.error('YouTube iframe element not found.');
    setPlayerSearching(false);
    return;
  }

  const searchQuery = encodeURIComponent(genre + ' instrumental ambience music');
  const youtubeUrl = `${PROXY_BASE}/youtube?q=${searchQuery}`;

  fetch(youtubeUrl)
    .then(response => response.json())
    .then(data => {
      if (!data || !data.items || data.items.length === 0) {
        console.warn('No YouTube results for genre:', genre);
        setPlayerSearching(false);
        return;
      }

      const videoId = data.items[0].id.videoId;
      if (!videoId) {
        console.warn('No videoId found in first YouTube result:', data.items[0]);
        setPlayerSearching(false);
        return;
      }

      // Hide the player loading overlay once the video frame has loaded.
      ytIframeEl.onload = () => setPlayerSearching(false);
      // Set iframe attributes to allow autoplay. Most browsers require muted autoplay.
      ytIframeEl.setAttribute('allow', 'autoplay; encrypted-media');
      // Use the privacy-enhanced "no-cookie" domain, which serves the embed
      // without the pre-roll advertising shown on the standard youtube.com player.
      // autoplay=1 + mute=1 lets the soundtrack start automatically in most browsers.
      ytIframeEl.src = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&showinfo=0&autoplay=1&mute=1`;
    })
    .catch(error => {
      console.error('Error fetching YouTube data:', error);
      setPlayerSearching(false);
    });
}

