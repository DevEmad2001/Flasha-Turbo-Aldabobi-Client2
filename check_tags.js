import fs from 'fs';

const content = fs.readFileSync('src/pages/Sales.tsx', 'utf8');

const tags = ['div', 'Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle', 'DialogTrigger', 'Button', 'Input', 'Select', 'SelectContent', 'SelectItem', 'SelectTrigger', 'SelectValue', 'Tabs', 'TabsList', 'TabsTrigger', 'TabsContent', 'Label', 'Checkbox', 'Badge', 'Table', 'thead', 'tbody', 'tr', 'th', 'td'];

console.log('Checking tag balance in src/pages/Sales.tsx...');

tags.forEach(tag => {
    // Basic regex for opening tags (doesn't handle attributes with > inside strings perfectly but good enough for structure)
    // Matches <tag> or <tag ...> but not <tag /> (self-closing)
    const openPattern = new RegExp(`<${tag}(\\s|>)`, 'g');
    const closePattern = new RegExp(`</${tag}>`, 'g');
    
    // Find all potential opening tags
    const openMatches = content.match(openPattern) || [];
    // Filter out self-closing tags if the regex caught them (though <tag ... /> usually won't match <tag> or <tag > exactly depending on regex, 
    // but <tag ...> matches <tag ... />. 
    // Better approach: count <tag ...> and subtract <tag ... />
    
    // Let's use a simpler approach for debugging:
    // Count occurrences of `<tag` (start of tag)
    // Count occurrences of `</tag>` (closing tag)
    // Count occurrences of `/>` (self-closing end) - this is hard to associate with specific tag without parsing.
    
    // Let's stick to the previous logic but refine it.
    // We want to count non-self-closing opening tags vs closing tags.
    
    let openCount = 0;
    let closeCount = (content.match(closePattern) || []).length;
    
    // Iterate over all <tag... matches
    let match;
    const tagRegex = new RegExp(`<${tag}(\\s[^>]*)?>`, 'g'); // Matches <tag> or <tag ...>
    while ((match = tagRegex.exec(content)) !== null) {
        if (!match[0].endsWith('/>')) {
            openCount++;
        }
    }

    if (openCount !== closeCount) {
        console.log(`${tag}: Open ${openCount}, Close ${closeCount} (Diff: ${openCount - closeCount})`);
    }
});

// Also check for brace balance
const openBraces = (content.match(/\{/g) || []).length;
const closeBraces = (content.match(/\}/g) || []).length;
console.log(`Braces: Open ${openBraces}, Close ${closeBraces} (Diff: ${openBraces - closeBraces})`);

// Check parentheses
const openParens = (content.match(/\(/g) || []).length;
const closeParens = (content.match(/\)/g) || []).length;
console.log(`Parentheses: Open ${openParens}, Close ${closeParens} (Diff: ${openParens - closeParens})`);
