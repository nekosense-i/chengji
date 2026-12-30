// Keep the existing report templates as the single source of layout and colours.
function buildScoreWorkbook(html, title) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;left:-100000px;top:0';
    const root = host.attachShadow({mode:'closed'});
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const css = doc.querySelector('style');
    css.textContent = css.textContent.replace(/\bbody\s*\{/, ':host {');
    root.append(css, ...doc.body.children);
    document.body.append(host);
    try {
        const detail = !!root.querySelector('.score-table');
        const columns = root.querySelector('tr').cells.length;
        const rows = [], heights = [], merges = [], styles = new Map();
        const widths = Array.from({length:columns}, (_,i) => ({wch: (detail ? [8,16,16,12,12,12,12,18] : [18,18,12])[i] || 14}));
        const fonts = ['<font><sz val="9"/><color rgb="FF1F2937"/><name val="Microsoft YaHei"/></font>'], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
        const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
        const formats = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
        const index = (list, item) => {
            const i = list.indexOf(item);
            return i < 0 ? list.push(item)-1 : i;
        };
        const rgb = color => 'FF' + color.match(/\d+/g).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('').toUpperCase();
        function styleId(el, numFmtId) {
            const s = getComputedStyle(el);
            const fontId = index(fonts, '<font>' + (Number(s.fontWeight)>=600?'<b/>':'') +
                `<sz val="${parseFloat(s.fontSize)*0.75}"/><color rgb="${rgb(s.color)}"/><name val="Microsoft YaHei"/></font>`);
            const fillId = s.backgroundColor === 'rgba(0, 0, 0, 0)' ? 0 :
                index(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb(s.backgroundColor)}"/><bgColor indexed="64"/></patternFill></fill>`);
            const borderId = !el.matches('th,td') ? 0 : index(borders, '<border>' + ['left','right','top','bottom'].map(side=>{
                const weight = parseFloat(s.getPropertyValue('border-'+side+'-width')) > 1 ? 'medium' : 'thin';
                return `<${side} style="${weight}"><color rgb="${rgb(s.getPropertyValue('border-'+side+'-color'))}"/></${side}>`;
            }).join('') + '<diagonal/></border>');
            const align = s.textAlign.includes('center') ? 'center' : s.textAlign==='right' ? 'right' : 'left';
            const vertical = s.verticalAlign==='top' ? 'top' : 'center';
            return index(formats, `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${align}" vertical="${vertical}" wrapText="1"/></xf>`);
        }
        function addRow(cells, height, spanTitle=false) {
            const r = rows.length, values = [];
            rows.push(values);
            heights.push({hpt:height});
            for (const el of cells) {
                const c = values.length, span = spanTitle ? columns : el.colSpan;
                const text = el.textContent.replace(/^\u00a0$/, '');
                let value = text, fmt = 0;
                // Only typed score columns may become numbers. Preserve names and class codes verbatim.
                if (el.matches('td') && span===1 && (detail ? c===0 || c>=3 : c===2)) {
                    if (/^\d+(\.\d+)?%$/.test(text)) {
                        value = parseFloat(text)/100;
                        fmt = 164;
                    } else if (/^[+-]?\d+(\.\d+)?$/.test(text)) {
                        value = Number(text);
                        fmt = c===6 ? 165 : text.includes('.') ? 166 : 0;
                    }
                }
                if (span>1) merges.push({s:{r,c}, e:{r,c:c+span-1}});
                else widths[c].wch = Math.min(48, Math.max(widths[c].wch, text.replace(/[^\x00-\x7f]/g,'xx').length+3));
                const id = styleId(el,fmt);
                for (let i=0;i<span;i++) {
                    styles.set(XLSX.utils.encode_cell({r,c:c+i}), id);
                    values.push(i ? '' : value);
                }
            }
        }
        for (const el of root.children) {
            if (el.matches('h2,p')) addRow([el], el.matches('h2') ? 26 : 20, true);
            if (el.matches('br')) addRow([], 14);
            if (el.matches('table')) for (const row of el.rows)
                addRow(row.cells, row.querySelector('.fill-cell') ? 54 : row.querySelector('th') ? 30 : 22);
        }
        const sheet = XLSX.utils.aoa_to_sheet(rows);
        Object.assign(sheet, {'!rows':heights,'!cols':widths,'!merges':merges});
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book,sheet,title);
        // SheetJS CE writes the workbook but does not emit custom cell styles.
        const zip = XLSX.CFB.read(new Uint8Array(XLSX.write(book,{type:'array',bookType:'xlsx'})),{type:'array'});
        const group = (name,list) => `<${name} count="${list.length}">${list.join('')}</${name}>`;
        const replace = (path, transform) => {
            const file = XLSX.CFB.find(zip, '/xl/'+path);
            file.content = new TextEncoder().encode(transform(new TextDecoder().decode(file.content)));
            file.size = file.content.length;
        };
        replace('styles.xml',()=>`<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="0.0%"/><numFmt numFmtId="165" formatCode="+0.0;-0.0;0.0"/><numFmt numFmtId="166" formatCode="0.0"/></numFmts>
${group('fonts',fonts)}${group('fills',fills)}${group('borders',borders)}
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
${group('cellXfs',formats)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
        replace('worksheets/sheet1.xml', xml=>xml.replace(/<c r="([A-Z]+\d+)"/g, (tag,ref)=>tag+' s="'+styles.get(ref)+'"')
            .replace(/ t="str"><v><\/v><\/c>/g, '/>'));
        return new Blob([new Uint8Array(XLSX.CFB.write(zip,{fileType:'zip',type:'array',compression:true}))],
            {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    } finally {
        host.remove();
    }
}
